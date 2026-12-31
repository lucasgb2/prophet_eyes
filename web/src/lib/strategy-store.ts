/**
 * Estratégias no banco: a biblioteca (com as prontas), os testes no histórico (cada um fica guardado, aprovado ou não), as
 * operações para o gráfico e o aviso no Telegram. Nada aqui envia ordens: o único efeito para fora é a mensagem de aviso.
 */
import { createHash } from 'node:crypto';
import { pool } from './db';
import { ruleCandles, testCandles } from './candles';
import { historyOf } from './b3-daily';
import { closedCount } from './journal';
import { bovaDaily, marketFor } from './market-index';
import { fmtPrice, type MarketId } from './markets';
import { loadCdi } from './performance-store';
import { checkDue } from './robot';
import { MAX_AGE_S } from './signal-watch';
import { strategyPlan, strategySignals, unfit, usesMarket, validateStrategy, warmup, type Strategy } from './strategy';
import { CATALOG, templateOf } from './strategy-catalog';
import { strategyChart, type StrategyChart } from './strategy-chart';
import { buildUniverse, cutPaper, HISTORY, isStock, paperData, TEST_VERSION, testStrategyInTurns, UNIVERSE, type Paper, type PaperData, type StrategyTest, type UniverseRow, type Verdict } from './strategy-test';
import { readLiquid } from './scan-store';
import { describeExit } from './strategy-text';
import type { Candle, Timeframe } from './types';

export const MAX_STRATEGIES = 50, MAX_ALERTS = 30;

/** Chaves na ordem em que o JSONB as guarda (tamanho, depois alfabética): a identidade não depende de como o objeto foi montado. */
const canon = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(canon)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, v]) => [k, canon(v)]))
      : x;
export const defHash = (s: Strategy) => createHash('sha1').update(JSON.stringify(canon(s))).digest('hex').slice(0, 16);

/** Definição lida do banco, na forma normalizada (o JSONB muda a ordem das chaves). */
export const readDef = (x: unknown): Strategy => { const v = validateStrategy(x); return v.ok ? v.value : (x as Strategy); };

export type TestSummary = {
  id: number; mode: 'symbol' | 'universe'; market: string | null; symbol: string | null; timeframe: string; testedAt: number; verdict: Verdict;
  /** Da definição de agora e com a régua de agora: só um teste assim autoriza aviso. */
  current: boolean;
  /** Feito com a régua de uma versão antiga do teste. */
  oldRuler: boolean;
  n: number; winRate: number | null; meanPct: number | null; /** Só no teste em um papel. */ totalReturnPct: number | null; buyHoldPct: number | null; profitFactor: number | null; avgBars: number | null; perPaperYear: number | null;
  edgePct: number | null; ciLow: number | null; ciHigh: number | null; notAbove: number | null; bovaEdgePct: number | null;
  /** O CDI dos mesmos dias, na mesma conta de "Deu lucro?" (lib/strategy-text.ts, profitOf). */
  cdiPct: number | null;
  /** Em que dados: quantos papéis, de quando a quando e, nas ações da B3, quando saiu a primeira operação. */
  papers: number; from: number | null; to: number | null; firstAt: number | null;
};
export type AlertRow = { id: number; strategyId: number; market: MarketId; symbol: string; timeframe: Timeframe; active: boolean };
export type StrategyRow = {
  id: number; name: string; def: Strategy;
  /** Chave da estratégia pronta (lib/strategy-catalog.ts), ou null se é do usuário. */
  template: string | null;
  note: string | null; updatedAt: number;
  /** O mais recente de cada definição e base (papel e timeframe, ou ações da B3), do mais novo ao mais antigo. */
  tests: TestSummary[];
  alerts: AlertRow[]; robots: { running: number; total: number };
};

// ---------------------------------------------------------------------------------------------------- biblioteca

/** Põe as estratégias prontas na biblioteca, uma vez por usuário: as que ele excluir não voltam sozinhas. */
async function seedCatalog(userId: number): Promise<void> {
  await pool.query(
    `WITH u AS (UPDATE users SET strategy_seed=1 WHERE id=$1 AND strategy_seed<1 RETURNING id)
     INSERT INTO strategies(user_id,name,def,template)
     SELECT u.id, t.x->>'name', t.x->'def', t.x->>'key' FROM u, jsonb_array_elements($2::jsonb) WITH ORDINALITY AS t(x, k) ORDER BY t.k`,
    [userId, JSON.stringify(CATALOG.map(({ key, name, def }) => ({ key, name, def })))]);
}

export async function listStrategies(userId: number): Promise<{ strategies: StrategyRow[]; variations: number }> {
  await seedCatalog(userId);
  const [rows, tests, alerts, robots, count] = await Promise.all([
    pool.query(`SELECT id, name, def, template, note, extract(epoch from updated_at)::float8 AS "updatedAt" FROM strategies WHERE user_id=$1 ORDER BY id`, [userId]),
    pool.query(
      `SELECT DISTINCT ON (strategy_id, def_hash, mode, market, symbol, timeframe, result->'v')
              id, strategy_id AS "strategyId", def_hash AS hash, mode, market, symbol, timeframe, verdict, extract(epoch from tested_at)::float8 AS "testedAt",
              coalesce((result->>'v')::int, 1) AS v, (result->>'n')::int AS n, (result->>'winRate')::float8 AS "winRate", (result->>'meanPct')::float8 AS "meanPct",
              (result->>'totalReturnPct')::float8 AS "totalReturnPct", (result->>'buyHoldPct')::float8 AS "buyHoldPct", (result->>'profitFactor')::float8 AS "profitFactor", (result->>'avgBars')::float8 AS "avgBars", (result->>'perPaperYear')::float8 AS "perPaperYear",
              (result->'ruler'->>'edgePct')::float8 AS "edgePct", (result->'ruler'->>'ciLow')::float8 AS "ciLow", (result->'ruler'->>'ciHigh')::float8 AS "ciHigh",
              (result->'ruler'->>'notAbove')::float8 AS "notAbove", (result->'bova'->>'edgePct')::float8 AS "bovaEdgePct",
              coalesce(result->'cdi'->>'totalPct', result->'cdi'->>'meanPct')::float8 AS "cdiPct",
              (result->>'papers')::int AS papers, (result->>'from')::float8 AS "from", (result->>'to')::float8 AS "to", (result->'sums'->0->>'t')::float8 AS "firstAt"
         FROM strategy_tests WHERE user_id=$1 AND strategy_id IS NOT NULL
        ORDER BY strategy_id, def_hash, mode, market, symbol, timeframe, result->'v', tested_at DESC`, [userId]),
    pool.query(`SELECT id, strategy_id AS "strategyId", market, symbol, timeframe, active FROM strategy_alerts WHERE user_id=$1 ORDER BY id`, [userId]),
    pool.query(`SELECT strategy_id AS id, count(*) FILTER (WHERE status='running')::int AS running, count(*)::int AS total FROM robots WHERE user_id=$1 AND strategy_id IS NOT NULL GROUP BY 1`, [userId]),
    pool.query(`SELECT count(DISTINCT def_hash)::int AS n FROM strategy_tests WHERE user_id=$1`, [userId]),
  ]);
  return {
    variations: count.rows[0].n,
    strategies: rows.rows.map((r): StrategyRow => {
      const hash = defHash(r.def), used = robots.rows.find((x) => x.id === r.id);
      return {
        ...r, def: readDef(r.def),
        tests: tests.rows.filter((t) => t.strategyId === r.id).sort((a, b) => b.testedAt - a.testedAt)
          .map(({ strategyId: _s, hash: h, v, ...t }): TestSummary => ({ ...t, current: h === hash && v === TEST_VERSION, oldRuler: v !== TEST_VERSION })),
        alerts: alerts.rows.filter((a) => a.strategyId === r.id),
        robots: { running: used?.running ?? 0, total: used?.total ?? 0 },
      };
    }),
  };
}

export type Draft = { name: string; def: Strategy; note: string | null };
type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ ok: false, error, status });

async function insertStrategy(userId: number, d: Draft, template: string | null): Promise<{ ok: true; id: number } | Fail> {
  const n = (await pool.query('SELECT count(*)::int AS n FROM strategies WHERE user_id=$1', [userId])).rows[0].n;
  if (n >= MAX_STRATEGIES) return fail(`Você já tem ${MAX_STRATEGIES} estratégias: exclua alguma.`);
  return { ok: true, id: (await pool.query('INSERT INTO strategies(user_id,name,def,note,template) VALUES ($1,$2,$3,$4,$5) RETURNING id', [userId, d.name, JSON.stringify(d.def), d.note, template])).rows[0].id };
}
export const createStrategy = (userId: number, d: Draft) => insertStrategy(userId, d, null);

/** Traz de volta uma estratégia pronta que foi excluída. */
export async function restoreTemplate(userId: number, key: string): Promise<{ ok: true; id: number } | Fail> {
  const t = templateOf(key);
  if (!t) return fail('estratégia pronta não encontrada', 404);
  if ((await pool.query('SELECT 1 FROM strategies WHERE user_id=$1 AND template=$2', [userId, key])).rowCount) return fail(`“${t.name}” já está na sua biblioteca.`, 409);
  return insertStrategy(userId, { name: t.name, def: t.def, note: null }, key);
}

/**
 * Salva uma estratégia do usuário (as prontas não mudam: uma variação é outra estratégia). Mudou qualquer regra: os avisos
 * dela desligam, porque o teste que os autorizava não vale mais. Os robôs seguem com a cópia das regras de quando foram ligados.
 */
export async function updateStrategy(userId: number, id: number, d: Draft): Promise<{ ok: true; alertsOff: number } | Fail> {
  const old = (await pool.query('SELECT def, template FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rows[0];
  if (!old) return fail('estratégia não encontrada', 404);
  if (old.template) return fail('As estratégias prontas não mudam. Edite uma cópia dela.', 409);
  await pool.query('UPDATE strategies SET name=$3, def=$4, note=$5, updated_at=now() WHERE id=$1 AND user_id=$2', [id, userId, d.name, JSON.stringify(d.def), d.note]);
  const off = defHash(old.def) !== defHash(d.def)
    ? (await pool.query('UPDATE strategy_alerts SET active=false WHERE strategy_id=$1 AND active', [id])).rowCount ?? 0 : 0;
  return { ok: true, alertsOff: off };
}

export const deleteStrategy = async (userId: number, id: number) =>
  ((await pool.query('DELETE FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rowCount ?? 0) > 0;

export async function getStrategy(userId: number, id: number): Promise<{ name: string; def: Strategy } | null> {
  const r = (await pool.query('SELECT name, def FROM strategies WHERE id=$1 AND user_id=$2', [id, userId])).rows[0];
  return r ? { name: r.name, def: readDef(r.def) } : null;
}

// ---------------------------------------------------------------------------------------------------- universo e teste

type Universe = { key: string; at: number; papers: Paper[] };
let universe: Universe | null = null;
const UNIVERSE_TTL_S = 6 * 3600;

/** O período que o teste nas ações da B3 cobre agora. null: o worker ainda não carregou o diário. */
export async function universeSpan(): Promise<{ from: number; to: number } | null> {
  const l = await readLiquid();
  return l && { from: l.from, to: l.to };
}

/** Ações líquidas da B3 (diário oficial). Fica em memória por algumas horas: montar leva alguns segundos. */
export async function loadUniverse(nowS = Date.now() / 1000): Promise<Paper[]> {
  const base = await readLiquid();
  if (!base) return [];
  const key = `${base.from}|${base.to}`;
  if (universe && universe.key === key && nowS - universe.at < UNIVERSE_TTL_S) return universe.papers;
  const { rows } = await pool.query(
    `SELECT symbol, extract(epoch from ts)::float8 AS time, open, high, low, close, volume, financial, dismes, event FROM scan_daily
      WHERE symbol = ANY($1) AND kind='A' AND ts BETWEEN to_timestamp($2) AND to_timestamp($3) ORDER BY symbol, ts`, [base.symbols, base.from, base.to]);
  const by = new Map<string, UniverseRow[]>();
  for (const r of rows as UniverseRow[]) if (isStock(r.symbol)) (by.get(r.symbol) ?? by.set(r.symbol, []).get(r.symbol)!).push(r);
  const papers = buildUniverse(by);
  universe = { key, at: nowS, papers };
  return papers;
}

/** As ações mais negociadas do último mês: sugestão de onde ligar robôs. */
export async function liquidStocks(count = 20): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT symbol FROM scan_daily WHERE kind='A' AND ts > (SELECT day FROM scan_state WHERE id=1) - interval '30 days' GROUP BY symbol ORDER BY sum(financial) DESC LIMIT $1`, [count * 2]);
  return rows.map((r) => r.symbol as string).filter(isStock).slice(0, count);
}

export class TestError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

/** O BOVA11 do dia: obrigatório só para a regra que olha a variação dele. Nas outras é uma comparação opcional, e a falta dele não impede o teste. */
const bovaCandles = (def: Strategy) => bovaDaily().catch((e) => {
  if (!usesMarket(def)) return null;
  throw new TestError(`Esta estratégia olha a variação do BOVA11, e não foi possível obter os candles dele: ${(e as Error).message}`, 502);
});
/** Só candles fechados: um candle pela metade daria sinal com um fechamento que ainda não existe. */
const paperCandles = (symbol: string, tf: Timeframe, market: MarketId) =>
  testCandles(symbol, tf, market).then((candles) => candles.slice(0, closedCount(candles, tf, market)), (e) => { throw new TestError(`Não foi possível obter os candles de ${symbol}: ${(e as Error).message}`, 502); });

/** O que há de um papel para testar: a tela avisa antes, em vez de rodar um teste que não vai dizer nada. */
export async function testData(symbol: string, tf: Timeframe, market: MarketId): Promise<PaperData & { error: string | null }> {
  const known = market === 'b3' ? await historyOf(symbol) : null, codes = { before: known?.before, now: known?.now };
  try { return { ...paperData(await paperCandles(symbol, tf, market), tf), ...codes, error: null }; }
  catch (e) { if (e instanceof TestError) return { ...paperData([], tf), ...codes, error: e.message }; throw e; }
}

export type TestParams = { mode: 'symbol' | 'universe'; market: MarketId; symbol: string; timeframe: Timeframe };

/** Roda o teste, guarda e devolve o resultado. */
export async function runStrategyTest(userId: number, id: number, p: TestParams): Promise<{ result: StrategyTest; testId: number }> {
  const s = await getStrategy(userId, id);
  if (!s) throw new TestError('estratégia não encontrada', 404);
  const { def } = s, base = p.mode === 'universe' ? { market: 'b3' as MarketId, timeframe: '1d' as Timeframe } : p;
  const no = unfit(def, base.market, base.timeframe);
  if (no) throw new TestError(no);
  let result: StrategyTest;
  if (p.mode === 'universe') {
    const [papers, bova, cdi] = await Promise.all([loadUniverse(), bovaCandles(def), loadCdi()]);
    if (!papers.length) throw new TestError('O diário das ações da B3 ainda está sendo carregado.', 409);
    result = await testStrategyInTurns(papers, def, 'universe', { timeframe: '1d', market: 'b3', bova, cdi });
  } else {
    const candles = await paperCandles(p.symbol, p.timeframe, p.market), need = Math.max(HISTORY.minCandles, warmup(def) + 1);
    if (candles.length < need) throw new TestError(`${p.symbol} tem só ${candles.length} candles em ${p.timeframe}: esta estratégia precisa de pelo menos ${need} para ser testada.`);
    const b3 = p.market === 'b3', bova = b3 && p.timeframe === '1d' ? await bovaCandles(def) : null, cdi = b3 ? await loadCdi() : null;
    result = await testStrategyInTurns([{ symbol: p.symbol, candles, eligible: candles.map(() => true) }], def, 'symbol', { timeframe: p.timeframe, market: p.market, symbol: p.symbol, bova, cdi });
  }
  const testId = (await pool.query(
    `INSERT INTO strategy_tests(user_id,strategy_id,name,def_hash,def,mode,market,symbol,timeframe,verdict,result) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [userId, id, s.name, defHash(def), JSON.stringify(def), result.mode, result.market, result.symbol, result.timeframe, result.verdict, JSON.stringify(result)])).rows[0].id;
  return { result, testId };
}

/** Teste guardado, com as regras que foram testadas (podem não ser mais as da estratégia). */
export async function getTestResult(userId: number, testId: number): Promise<{ result: StrategyTest; def: Strategy; testedAt: number } | null> {
  const r = (await pool.query('SELECT result, def, extract(epoch from tested_at)::float8 AS "testedAt" FROM strategy_tests WHERE id=$1 AND user_id=$2', [testId, userId])).rows[0];
  return r ? { result: r.result, def: readDef(r.def), testedAt: r.testedAt } : null;
}

/** Candles e operações de um papel de um teste guardado, refeitos com as regras e o período dele. */
export async function testChart(userId: number, testId: number, symbol: string): Promise<StrategyChart & { symbol: string; market: MarketId; timeframe: Timeframe; def: Strategy }> {
  const t = (await pool.query(
    `SELECT def, mode, market, symbol, timeframe, (result->>'from')::float8 AS "from", (result->>'to')::float8 AS "to" FROM strategy_tests WHERE id=$1 AND user_id=$2`, [testId, userId])).rows[0];
  if (!t) throw new TestError('teste não encontrado', 404);
  const def = readDef(t.def), universal = t.mode === 'universe', name = universal ? symbol : t.symbol;
  const papers = universal ? (await loadUniverse()).filter((p) => p.symbol === name)
    : [await paperCandles(name, t.timeframe, t.market).then((candles): Paper => ({ symbol: name, candles, eligible: candles.map(() => true) }))];
  if (!papers.length) throw new TestError('esse papel não está no teste', 404);
  const chart = strategyChart(papers.map((p) => cutPaper(p, t.from, t.to, universal ? UNIVERSE.minCandles : 1)).filter((p) => p.candles.length), def, usesMarket(def) ? await bovaCandles(def) : null);
  return { ...chart, symbol: name, market: universal ? 'b3' : t.market, timeframe: t.timeframe, def };
}

// ---------------------------------------------------------------------------------------------------- avisos

type Evidence = { verdict: Verdict; mode: 'symbol' | 'universe'; n: number; meanPct: number | null };

/**
 * Teste que autoriza o aviso num papel: da definição atual, com a régua atual, no mesmo mercado e timeframe, nas ações
 * líquidas da B3 ou no próprio papel (aprovada em um papel não vale para os outros). O das ações, com mais operações, vale primeiro.
 */
async function authorizingTest(strategyId: number, def: Strategy, a: { market: string; symbol: string; timeframe: string }): Promise<Evidence | null> {
  return (await pool.query(
    `SELECT verdict, mode, (result->>'n')::int AS n, (result->>'meanPct')::float8 AS "meanPct" FROM strategy_tests
      WHERE strategy_id=$1 AND def_hash=$2 AND (result->>'v')::int=$3 AND market=$4 AND timeframe=$5 AND (mode='universe' OR symbol=$6)
      ORDER BY (mode='universe') DESC, tested_at DESC LIMIT 1`, [strategyId, defHash(def), TEST_VERSION, a.market, a.timeframe, a.symbol])).rows[0] ?? null;
}

type NeedsConfirm = Fail & { needsConfirm: true; verdict: Verdict };
/** Pode ligar? null = pode; senão, o que falta (testar, ou confirmar que o teste não aprovou). */
async function blockedAlert(strategyId: number, def: Strategy, a: { market: string; symbol: string; timeframe: string }, force: boolean): Promise<Fail | NeedsConfirm | null> {
  const no = unfit(def, a.market, a.timeframe);
  if (no) return fail(no);
  const t = await authorizingTest(strategyId, def, a);
  if (!t) return fail(`Teste esta estratégia ${a.market === 'b3' && a.timeframe === '1d' ? `nas ações líquidas da B3 ou em ${a.symbol}` : `em ${a.symbol}, no ${a.timeframe},`} antes de ligar o aviso. Qualquer mudança nas regras exige testar de novo.`, 409);
  if (t.verdict !== 'aprovada' && !force) return { ...fail(`O teste desta estratégia deu “${t.verdict}”. Ligar o aviso mesmo assim?`, 409), needsConfirm: true, verdict: t.verdict };
  return null;
}

export async function createAlert(userId: number, strategyId: number, market: MarketId, symbol: string, timeframe: Timeframe, force: boolean): Promise<{ ok: true; id: number } | Fail | NeedsConfirm> {
  const s = await getStrategy(userId, strategyId);
  if (!s) return fail('estratégia não encontrada', 404);
  const n = (await pool.query('SELECT count(*)::int AS n FROM strategy_alerts WHERE user_id=$1', [userId])).rows[0].n;
  if (n >= MAX_ALERTS) return fail(`Você já tem ${MAX_ALERTS} avisos: exclua algum.`);
  const no = await blockedAlert(strategyId, s.def, { market, symbol, timeframe }, force);
  if (no) return no;
  return { ok: true, id: (await pool.query(
    `INSERT INTO strategy_alerts(user_id,strategy_id,market,symbol,timeframe) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (strategy_id,market,symbol,timeframe) DO UPDATE SET active=true RETURNING id`, [userId, strategyId, market, symbol, timeframe])).rows[0].id };
}

export async function setAlertActive(userId: number, alertId: number, active: boolean, force: boolean): Promise<{ ok: true } | Fail | NeedsConfirm> {
  const a = (await pool.query(
    `SELECT a.strategy_id AS "strategyId", a.market, a.symbol, a.timeframe, s.def FROM strategy_alerts a JOIN strategies s ON s.id=a.strategy_id WHERE a.id=$1 AND a.user_id=$2`, [alertId, userId])).rows[0];
  if (!a) return fail('aviso não encontrado', 404);
  const no = active ? await blockedAlert(a.strategyId, readDef(a.def), a, force) : null;
  if (no) return no;
  await pool.query('UPDATE strategy_alerts SET active=$3 WHERE id=$1 AND user_id=$2', [alertId, userId, active]);
  return { ok: true };
}

export const deleteAlert = async (userId: number, alertId: number) =>
  ((await pool.query('DELETE FROM strategy_alerts WHERE id=$1 AND user_id=$2', [alertId, userId])).rowCount ?? 0) > 0;

const VERDICT_TEXT: Record<string, string> = { aprovada: 'aprovada', reprovada: 'reprovada', inconclusiva: 'inconclusiva (poucos dados)' };
const brDate = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/');
const num = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
const signed = (x: number, d = 1) => `${x > 0 ? '+' : ''}${num(x, d)}%`;

/** Texto do aviso. `candles`: só os fechados, e o sinal é o do último. Só informa: nunca há ordem. */
export function alertMessage(a: { name: string; market: MarketId; symbol: string; timeframe: string; def: Strategy }, candles: Candle[], test: Evidence, index: Candle[] | null = null): string {
  const i = candles.length - 1, last = candles[i], { target } = a.def.exit;
  const lv = strategyPlan(candles, a.def, index).levels(i, last.close);
  const goal = lv?.target ?? (target?.t === 'high' ? Math.max(...candles.slice(-target.n).map((x) => x.high)) : null);
  const at = (label: string, price: number) => `${label} ${fmtPrice(a.market, a.symbol, price)} (${signed((price / last.close - 1) * 100)})`;
  const levels = [lv?.stop != null ? at('stop loss', lv.stop) : null, goal != null ? at('stop gain', goal) : null].filter(Boolean);
  return [
    `📈 Estratégia “${a.name}” · ${a.symbol} · ${a.timeframe}`,
    `Sinal de compra no fechamento de ${brDate(last.time)} (${fmtPrice(a.market, a.symbol, last.close)}).`,
    `Se comprar na abertura seguinte, a regra sai por: ${describeExit(a.def).join('; ')}.`,
    levels.length ? `Níveis a partir do fechamento: ${levels.join(' e ')}. A abertura muda essas contas; se ela já vier além de um deles, a regra não compra.` : null,
    `Teste no histórico: ${VERDICT_TEXT[test.verdict] ?? test.verdict}${test.n ? `, ${test.n} operações${test.meanPct != null ? `, média de ${signed(test.meanPct, 2)} por operação` : ''}` : ''} (${test.mode === 'universe' ? 'ações líquidas da B3' : 'neste papel'}).`,
    'Este é só um aviso: nenhuma ordem foi enviada. Não é recomendação.',
  ].filter(Boolean).join('\n');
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
  const cache = new Map<string, Promise<Awaited<ReturnType<typeof ruleCandles>> | null>>();
  let failed = 0;
  for (const r of rows) {
    const a = { ...r, def: readDef(r.def) };
    try {
      const key = `${a.market}|${a.symbol}|${a.timeframe}`;
      if (!cache.has(key) && a.market === 'b3' && !checkDue(lastRun.get(key), a.timeframe, nowS)) continue;
      if (!cache.has(key)) cache.set(key, ruleCandles(a.symbol, a.timeframe, a.market, 'production', nowS).catch((e) => { console.error('estratégia', key, e.message); return null; }));
      const data = await cache.get(key)!;
      if (!data || data.stale || !data.candles.length) continue;
      const closed = data.candles.slice(0, closedCount(data.candles, a.timeframe, a.market, nowS)), last = closed.at(-1);
      const index = await marketFor(a.def, last, nowS);
      if (index === 'wait') continue; // o BOVA11 de hoje ainda não chegou: tenta na próxima volta
      lastRun.set(key, nowS);
      if (closed.length < 2 || !last) continue;
      if (!strategySignals(closed, a.def, index).signal[closed.length - 1] || nowS - last.time > (MAX_AGE_S[a.timeframe as Timeframe] ?? 86400)) continue;
      const test = await authorizingTest(a.strategyId, a.def, a);
      if (!test) { console.error('estratégia', a.id, 'sem teste da definição atual: aviso não enviado'); continue; }
      const sentKey = `estrategia|${a.id}|${last.time}`;
      if (!(await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [a.userId, sentKey])).rowCount) continue;
      const ok = await send(a.chat, alertMessage(a, closed, test, index)).catch((e) => { console.error('estratégia aviso', a.id, e.message); return false; });
      if (!ok) { failed++; await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key=$2', [a.userId, sentKey]); }
    } catch (e) { console.error('estratégia', a.id, e); }
  }
  if (failed) throw new Error(`aviso de estratégia não enviado em ${failed} caso(s)`);
}
