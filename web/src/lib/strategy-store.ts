/**
 * Estratégias no banco: salvar, testar no histórico (cada teste fica guardado, aprovado ou não) e avisar no Telegram.
 * Nada aqui envia ordens: o único efeito para fora é a mensagem de aviso.
 */
import { createHash } from 'node:crypto';
import { pool } from './db';
import { getCandles } from './candles';
import { closedCount } from './journal';
import { fmtPrice, type MarketId } from './markets';
import { checkDue } from './robot';
import { MAX_AGE_S } from './signal-watch';
import { strategySignals, type Strategy } from './strategy';
import { buildUniverse, testStrategy, type Paper, type StrategyTest, type UniverseRow } from './strategy-test';
import type { Candle, Timeframe } from './types';

export const MAX_STRATEGIES = 30, MAX_ALERTS = 30;
const BOVA = 'BOVA11';

export const defHash = (s: Strategy) => createHash('sha1').update(JSON.stringify(s)).digest('hex').slice(0, 16);

export type TestSummary = { id: number; current: boolean; mode: string; market: string | null; symbol: string | null; timeframe: string; verdict: string; testedAt: number; n: number; meanPct: number | null };
export type AlertRow = { id: number; strategyId: number; market: string; symbol: string; timeframe: string; active: boolean };
export type StrategyRow = { id: number; name: string; def: Strategy; hash: string; updatedAt: number; tests: TestSummary[]; alerts: AlertRow[] };

export async function listStrategies(userId: number): Promise<{ strategies: StrategyRow[]; variations: number }> {
  const rows = (await pool.query(
    `SELECT id, name, def, extract(epoch from updated_at)::float8 AS "updatedAt" FROM strategies WHERE user_id=$1 ORDER BY id`, [userId])).rows;
  const tests = (await pool.query(
    `SELECT id, strategy_id AS "strategyId", def_hash AS hash, mode, market, symbol, timeframe, verdict, extract(epoch from tested_at)::float8 AS "testedAt",
            (result->>'n')::int AS n, (result->>'meanPct')::float8 AS "meanPct"
       FROM strategy_tests WHERE user_id=$1 AND strategy_id IS NOT NULL ORDER BY tested_at DESC`, [userId])).rows;
  const alerts = (await pool.query(
    `SELECT id, strategy_id AS "strategyId", market, symbol, timeframe, active FROM strategy_alerts WHERE user_id=$1 ORDER BY id`, [userId])).rows as AlertRow[];
  const variations = (await pool.query(`SELECT count(DISTINCT def_hash)::int AS n FROM strategy_tests WHERE user_id=$1`, [userId])).rows[0].n as number;
  return {
    variations,
    strategies: rows.map((r) => {
      const hash = defHash(r.def);
      return {
        id: r.id, name: r.name, def: r.def, hash, updatedAt: r.updatedAt,
        tests: tests.filter((t) => t.strategyId === r.id).slice(0, 10).map(({ strategyId: _s, hash: h, ...t }) => ({ ...t, current: h === hash })),
        alerts: alerts.filter((a) => a.strategyId === r.id),
      };
    }),
  };
}

export async function createStrategy(userId: number, name: string, def: Strategy): Promise<number | null> {
  const n = (await pool.query('SELECT count(*)::int AS n FROM strategies WHERE user_id=$1', [userId])).rows[0].n;
  if (n >= MAX_STRATEGIES) return null;
  return (await pool.query('INSERT INTO strategies(user_id,name,def) VALUES ($1,$2,$3) RETURNING id', [userId, name, JSON.stringify(def)])).rows[0].id;
}

/** Salva. Mudou qualquer número da estratégia: os avisos dela desligam, porque o teste que os autorizava não vale mais. */
export async function updateStrategy(userId: number, id: number, name: string, def: Strategy): Promise<{ ok: boolean; alertsOff: number }> {
  const old = (await pool.query('SELECT def FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rows[0];
  if (!old) return { ok: false, alertsOff: 0 };
  await pool.query('UPDATE strategies SET name=$3, def=$4, updated_at=now() WHERE id=$1 AND user_id=$2', [id, userId, name, JSON.stringify(def)]);
  const off = defHash(old.def) !== defHash(def)
    ? (await pool.query('UPDATE strategy_alerts SET active=false WHERE strategy_id=$1 AND active', [id])).rowCount ?? 0 : 0;
  return { ok: true, alertsOff: off };
}

export const deleteStrategy = async (userId: number, id: number) =>
  ((await pool.query('DELETE FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rowCount ?? 0) > 0;

// ---------------------------------------------------------------------------------------------------- universo e teste

type Universe = { key: string; at: number; papers: Paper[] };
let universe: Universe | null = null;
const UNIVERSE_TTL_S = 6 * 3600;
const SYMBOL_RE = /^[A-Z0-9]{4}(3|4|5|6|11)$/;

/** Ações líquidas da B3 (diário da varredura). Fica em memória por algumas horas: montar leva alguns segundos. */
export async function loadUniverse(nowS = Date.now() / 1000): Promise<Paper[]> {
  const state = (await pool.query('SELECT extract(epoch from max(ts))::float8 AS last, count(*)::int AS n FROM scan_daily')).rows[0];
  const key = `${state.last}|${state.n}`;
  if (universe && universe.key === key && nowS - universe.at < UNIVERSE_TTL_S) return universe.papers;
  const { rows } = await pool.query(
    `SELECT symbol, extract(epoch from ts)::float8 AS time, open, high, low, close, volume, financial, dismes FROM scan_daily ORDER BY symbol, ts`);
  const by = new Map<string, UniverseRow[]>();
  for (const r of rows as UniverseRow[]) if (SYMBOL_RE.test(r.symbol)) (by.get(r.symbol) ?? by.set(r.symbol, []).get(r.symbol)!).push(r);
  const papers = buildUniverse(by);
  universe = { key, at: nowS, papers };
  return papers;
}

export class TestError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

async function bovaCandles(): Promise<Candle[]> {
  try { return (await getCandles(BOVA, '1d', 'b3')).candles; }
  catch (e) { throw new TestError(`Não foi possível obter o ${BOVA} para comparar: ${(e as Error).message}`, 502); }
}

export type TestParams = { mode: 'symbol' | 'universe'; market: MarketId; symbol: string; timeframe: Timeframe; env: 'production' | 'testnet' };

/** Roda o teste, guarda e devolve o resultado com quantas variações já foram testadas. */
export async function runStrategyTest(userId: number, id: number, p: TestParams): Promise<{ result: StrategyTest; hash: string; variations: number; testId: number }> {
  const row = (await pool.query('SELECT name, def FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rows[0];
  if (!row) throw new TestError('estratégia não encontrada', 404);
  const def: Strategy = row.def, hash = defHash(def);
  let result: StrategyTest;
  if (p.mode === 'universe') {
    const [papers, bova] = await Promise.all([loadUniverse(), bovaCandles()]);
    if (!papers.length) throw new TestError('A varredura ainda não carregou o diário das ações da B3.', 409);
    result = testStrategy(papers, def, 'universe', { timeframe: '1d', market: 'b3', bova });
  } else {
    let candles: Candle[];
    try { candles = (await getCandles(p.symbol, p.timeframe, p.market, p.env)).candles; }
    catch (e) { throw new TestError(`Não foi possível obter os candles de ${p.symbol}: ${(e as Error).message}`, 502); }
    if (candles.length < 60) throw new TestError(`${p.symbol} tem só ${candles.length} candles em ${p.timeframe}: pouco para testar.`);
    const bova = p.timeframe === '1d' && p.market === 'b3' ? await bovaCandles() : null;
    result = testStrategy([{ symbol: p.symbol, candles, eligible: candles.map(() => true) }], def, 'symbol', { timeframe: p.timeframe, market: p.market, symbol: p.symbol, bova });
  }
  const testId = (await pool.query(
    `INSERT INTO strategy_tests(user_id,strategy_id,name,def_hash,def,mode,market,symbol,timeframe,verdict,result) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [userId, id, row.name, hash, JSON.stringify(def), result.mode, result.market, result.symbol, result.timeframe, result.verdict, JSON.stringify(result)])).rows[0].id;
  const variations = (await pool.query('SELECT count(DISTINCT def_hash)::int AS n FROM strategy_tests WHERE user_id=$1', [userId])).rows[0].n;
  return { result, hash, variations, testId };
}

export async function getTestResult(userId: number, testId: number): Promise<{ result: StrategyTest; current: boolean } | null> {
  const r = (await pool.query(
    `SELECT t.result, t.def_hash AS hash, s.def AS "currentDef" FROM strategy_tests t LEFT JOIN strategies s ON s.id=t.strategy_id WHERE t.id=$1 AND t.user_id=$2`, [testId, userId])).rows[0];
  return r ? { result: r.result, current: !!r.currentDef && defHash(r.currentDef) === r.hash } : null;
}

// ---------------------------------------------------------------------------------------------------- avisos

/** Teste mais recente da definição atual no mesmo timeframe (o do modo universo vale para o diário). null = nunca testada. */
export async function authorizingTest(strategyId: number, def: Strategy, timeframe: string): Promise<{ verdict: string; mode: string; n: number; meanPct: number | null } | null> {
  const r = (await pool.query(
    `SELECT verdict, mode, (result->>'n')::int AS n, (result->>'meanPct')::float8 AS "meanPct" FROM strategy_tests
      WHERE strategy_id=$1 AND def_hash=$2 AND timeframe=$3 ORDER BY tested_at DESC LIMIT 1`, [strategyId, defHash(def), timeframe])).rows[0];
  return r ?? null;
}

export async function createAlert(userId: number, strategyId: number, market: MarketId, symbol: string, timeframe: Timeframe, force: boolean):
  Promise<{ ok: true; id: number } | { ok: false; error: string; status: number; needsConfirm?: boolean; verdict?: string }> {
  const s = (await pool.query('SELECT def FROM strategies WHERE id=$1 AND user_id=$2', [strategyId, userId])).rows[0];
  if (!s) return { ok: false, error: 'estratégia não encontrada', status: 404 };
  const n = (await pool.query('SELECT count(*)::int AS n FROM strategy_alerts WHERE user_id=$1', [userId])).rows[0].n;
  if (n >= MAX_ALERTS) return { ok: false, error: `Você já tem ${MAX_ALERTS} avisos: exclua algum.`, status: 400 };
  const t = await authorizingTest(strategyId, s.def, timeframe);
  if (!t) return { ok: false, error: `Teste esta estratégia no histórico (em ${timeframe}) antes de ligar o aviso. Qualquer mudança nela exige testar de novo.`, status: 409 };
  if (t.verdict !== 'aprovada' && !force) return { ok: false, error: `O último teste em ${timeframe} deu “${t.verdict}”. Ligar mesmo assim?`, status: 409, needsConfirm: true, verdict: t.verdict };
  const id = (await pool.query(
    `INSERT INTO strategy_alerts(user_id,strategy_id,market,symbol,timeframe) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (strategy_id,market,symbol,timeframe) DO UPDATE SET active=true RETURNING id`, [userId, strategyId, market, symbol, timeframe])).rows[0].id;
  return { ok: true, id };
}

export async function setAlertActive(userId: number, alertId: number, active: boolean, force: boolean) {
  const a = (await pool.query(
    `SELECT a.strategy_id AS "strategyId", a.timeframe, s.def FROM strategy_alerts a JOIN strategies s ON s.id=a.strategy_id WHERE a.id=$1 AND a.user_id=$2`, [alertId, userId])).rows[0];
  if (!a) return { ok: false as const, error: 'aviso não encontrado', status: 404 };
  if (active) {
    const t = await authorizingTest(a.strategyId, a.def, a.timeframe);
    if (!t) return { ok: false as const, error: `A estratégia mudou desde o último teste em ${a.timeframe}: teste de novo antes de ligar o aviso.`, status: 409 };
    if (t.verdict !== 'aprovada' && !force) return { ok: false as const, error: `O último teste em ${a.timeframe} deu “${t.verdict}”. Ligar mesmo assim?`, status: 409, needsConfirm: true, verdict: t.verdict };
  }
  await pool.query('UPDATE strategy_alerts SET active=$3 WHERE id=$1 AND user_id=$2', [alertId, userId, active]);
  return { ok: true as const };
}

export const deleteAlert = async (userId: number, alertId: number) =>
  ((await pool.query('DELETE FROM strategy_alerts WHERE id=$1 AND user_id=$2', [alertId, userId])).rowCount ?? 0) > 0;

const VERDICT_TEXT: Record<string, string> = { aprovada: 'aprovada', reprovada: 'reprovada', inconclusiva: 'inconclusiva (poucas operações)' };
const brDate = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/');
const num = (x: number, d = 1) => x.toFixed(d).replace('.', ',');

/** Texto do aviso. Só informa: nunca há ordem. */
export function alertMessage(a: { name: string; market: MarketId; symbol: string; timeframe: string; def: Strategy }, candle: Candle, test: { verdict: string; mode: string; n: number; meanPct: number | null }): string {
  const px = (n: number) => fmtPrice(a.market, a.symbol, n);
  const exit = [
    a.def.exit.stopPct != null ? `stop loss ${num(a.def.exit.stopPct)}% (${px(candle.close * (1 - a.def.exit.stopPct / 100))})` : null,
    a.def.exit.targetPct != null ? `stop gain ${num(a.def.exit.targetPct)}% (${px(candle.close * (1 + a.def.exit.targetPct / 100))})` : null,
    a.def.exit.maxBars != null ? `prazo de ${a.def.exit.maxBars} candles` : null,
  ].filter(Boolean);
  return [
    `📈 Estratégia “${a.name}” · ${a.symbol} · ${a.timeframe}`,
    `Sinal de compra no fechamento de ${brDate(candle.time)} (${px(candle.close)}).`,
    `Se comprar na abertura seguinte, a regra sai por: ${exit.join(', ')} (contas a partir do fechamento; a abertura pode diferir).`,
    `Teste no histórico: ${VERDICT_TEXT[test.verdict] ?? test.verdict}${test.n ? `, ${test.n} operações${test.meanPct != null ? `, média de ${test.meanPct > 0 ? '+' : ''}${num(test.meanPct, 2)}% por operação` : ''}` : ''} (${test.mode === 'universe' ? 'ações líquidas da B3' : 'neste papel'}).`,
    'Este é só um aviso: nenhuma ordem foi enviada. Não é recomendação.',
  ].join('\n');
}

// Última consulta de cada par da B3 (em memória): a brapi tem cota, então vale a mesma cadência dos robôs.
const lastRun = new Map<string, number>();

/**
 * Procura sinal no último candle fechado de cada papel com aviso ligado e manda no Telegram, uma vez por aviso e candle
 * (`signal_sent` impede repetir e é liberado se o envio falhar). Só o worker chama.
 */
export async function runStrategyAlerts(send: (chatId: string, text: string) => Promise<boolean>, nowS = Date.now() / 1000): Promise<void> {
  const rows = (await pool.query(
    `SELECT a.id, a.user_id AS "userId", a.strategy_id AS "strategyId", a.market, a.symbol, a.timeframe, s.name, s.def, u.telegram_chat_id AS chat
       FROM strategy_alerts a JOIN strategies s ON s.id=a.strategy_id JOIN users u ON u.id=a.user_id
      WHERE a.active AND u.telegram_chat_id IS NOT NULL ORDER BY a.id`)).rows;
  const cache = new Map<string, Promise<Awaited<ReturnType<typeof getCandles>> | null>>();
  let failed = 0;
  for (const a of rows) {
    try {
      const key = `${a.market}|${a.symbol}|${a.timeframe}`;
      if (!cache.has(key) && a.market === 'b3' && !checkDue(lastRun.get(key), a.timeframe as Timeframe, nowS)) continue;
      if (!cache.has(key)) cache.set(key, getCandles(a.symbol, a.timeframe, a.market).catch((e) => { console.error('estratégia', key, e.message); return null; }));
      const data = await cache.get(key)!;
      if (!data || data.stale || !data.candles.length) continue;
      lastRun.set(key, nowS);
      const closed = closedCount(data.candles, a.timeframe, a.market, nowS);
      if (closed < 2) continue;
      const sig = strategySignals(data.candles.slice(0, closed), a.def);
      const last = data.candles[closed - 1];
      if (!sig.signal[closed - 1] || nowS - last.time > (MAX_AGE_S[a.timeframe as Timeframe] ?? 86400)) continue;
      const test = await authorizingTest(a.strategyId, a.def, a.timeframe);
      if (!test) { console.error('estratégia', a.id, 'sem teste da definição atual: aviso não enviado'); continue; }
      const sentKey = `estrategia|${a.id}|${last.time}`;
      if (!(await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [a.userId, sentKey])).rowCount) continue;
      const ok = await send(a.chat, alertMessage(a, last, test)).catch((e) => { console.error('estratégia aviso', a.id, e.message); return false; });
      if (!ok) { failed++; await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key=$2', [a.userId, sentKey]); }
    } catch (e) { console.error('estratégia', a.id, e); }
  }
  if (failed) throw new Error(`aviso de estratégia não enviado em ${failed} caso(s)`);
}

