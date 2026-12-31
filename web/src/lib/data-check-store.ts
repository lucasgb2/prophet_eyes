import { pool } from './db';
import { ensureSchema } from './schema';
import { isTradingDay } from './market';
import { aggregateMinutes } from './rtd';
import { minuteCandles, profitCandles } from './rtd-store';
import { yfCandles } from './yf';
import { errText } from './sources';
import {
  badMessage, checkCandles, checkDay, checkProfitDay, checkRecording, compareCandles, missingSource, worst,
  type BadGroup, type Check, type DaySnap, type Verdict,
} from './data-check';
import type { Candle, Timeframe } from './types';

const BRT = 3 * 3600;
export const brDayOf = (epochS: number) => new Date((epochS - BRT) * 1000).toISOString().slice(0, 10);
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00-03:00`) / 1000;
/** Depois daqui o pregão e o after-market acabaram (mesmo limite de lib/market.ts). */
export const closeOf = (day: string) => Date.parse(`${day}T18:50:00-03:00`) / 1000;
/** Os valores do dia ficam no Profit até a pré-abertura do dia seguinte; depois disso podem ser os de outro dia. */
const readableUntil = (day: string) => dayStart(day) + 86400 + 9 * 3600;

const num = (x: unknown) => (x == null ? null : Number(x));

type Snap = DaySnap & { fin: number | null; trades: number | null; prevClose: number | null };

/**
 * Valores do dia do Profit: já guardados, ou lidos agora do último que a ponte enviou, se isso ainda é do dia
 * (depois do fechamento, antes da pré-abertura seguinte, e diferente do dia anterior).
 */
export async function captureDaily(symbol: string, day: string, nowS = Date.now() / 1000): Promise<{ snap: Snap | null; why?: string }> {
  const have = (await pool.query(`SELECT open, high, low, close, qty, fin, trades, prev_close FROM rtd_daily WHERE symbol=$1 AND day=$2`, [symbol, day])).rows[0];
  if (have) return { snap: { open: have.open, high: have.high, low: have.low, close: have.close, qty: have.qty, fin: have.fin, trades: have.trades, prevClose: have.prev_close } };
  if (!isTradingDay(dayStart(day) + 12 * 3600)) return { snap: null, why: 'não é dia de pregão (o Profit ainda mostra os valores do último pregão)' };
  if (nowS < closeOf(day)) return { snap: null, why: 'o pregão ainda não fechou' };
  if (nowS >= readableUntil(day)) return { snap: null, why: 'os valores do dia não foram guardados a tempo (o Profit só os mantém até a pré-abertura seguinte)' };
  const r = (await pool.query(
    `SELECT price, open, high, low, prev_close, qty, fin, trades, extract(epoch from received_at)::float8 AS received FROM live_quotes WHERE symbol=$1`, [symbol])).rows[0];
  if (!r) return { snap: null, why: 'a ponte nunca enviou este papel' };
  if (r.received > nowS + 60) return { snap: null, why: 'a leitura do Profit é posterior ao momento da conferência (relógio errado?)' };
  if (r.received < closeOf(day)) return { snap: null, why: 'a ponte não enviou nada depois do fechamento deste dia' };
  if (!(r.open > 0 && r.high > 0 && r.low > 0 && r.price > 0 && r.qty > 0)) return { snap: null, why: 'o Profit não informou todos os valores do dia (abertura, máxima, mínima, último e quantidade)' };
  const prev = (await pool.query(`SELECT open, high, low, qty FROM rtd_daily WHERE symbol=$1 AND day < $2 ORDER BY day DESC LIMIT 1`, [symbol, day])).rows[0];
  if (prev && prev.open === r.open && prev.high === r.high && prev.low === r.low && prev.qty === r.qty) {
    return { snap: null, why: 'valores idênticos aos do pregão anterior: o Profit não atualizou (papel sem negócios?)' };
  }
  await pool.query(
    `INSERT INTO rtd_daily(symbol,day,open,high,low,close,qty,fin,trades,prev_close) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (symbol,day) DO NOTHING`,
    [symbol, day, r.open, r.high, r.low, r.price, r.qty, r.fin, r.trades, r.prev_close]);
  return { snap: { open: r.open, high: r.high, low: r.low, close: r.price, qty: r.qty, fin: r.fin, trades: r.trades, prevClose: r.prev_close } };
}

/** Candles que a brapi já tem guardados (só o cache: a conferência nunca gasta consulta da brapi). */
async function cached(symbol: string, tf: string, from: number, to: number): Promise<Candle[]> {
  const { rows } = await pool.query(
    `SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, volume FROM candles
      WHERE symbol=$1 AND timeframe=$2 AND ts >= to_timestamp($3) AND ts < to_timestamp($4) ORDER BY ts`, [symbol, tf, from, to]);
  return rows;
}

export type SymbolResult = { day: string; symbol: string; verdict: Verdict; checks: Check[] };

async function saveChecks(day: string, symbol: string, checks: Check[], nowS: number) {
  for (const c of checks) {
    await pool.query(
      `INSERT INTO data_check(day,symbol,kind,verdict,detail,metrics,checked_at) VALUES ($1,$2,$3,$4,$5,$6,to_timestamp($7))
       ON CONFLICT (day,symbol,kind) DO UPDATE SET verdict=EXCLUDED.verdict, detail=EXCLUDED.detail, metrics=EXCLUDED.metrics, checked_at=EXCLUDED.checked_at`,
      [day, symbol, c.kind, c.verdict, c.detail, JSON.stringify(c.metrics, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)), nowS]);
  }
}

/**
 * Confere um dia (AAAA-MM-DD) de cada papel que a ponte envia: o que ela gravou contra o que o Profit informa do dia
 * e contra yfinance e brapi. Idempotente: rodar de novo regrava o resultado do dia.
 */
export async function runDataCheck(day: string, nowS = Date.now() / 1000): Promise<SymbolResult[]> {
  await ensureSchema();
  const from = dayStart(day), to = from + 86400;
  const symbols = (await pool.query(
    `SELECT symbol FROM rtd_minute WHERE ts >= to_timestamp($1) AND ts < to_timestamp($2)
     UNION SELECT symbol FROM live_quotes WHERE received_at >= to_timestamp($3) ORDER BY symbol`, [from, to, from - 3 * 86400])).rows.map((r) => r.symbol as string);
  // "sem minutos" só é falha depois que a ponte gravou pela primeira vez (antes disso ela nem existia)
  const first = (await pool.query(`SELECT extract(epoch from min(ts))::float8 AS t FROM rtd_minute`)).rows[0]?.t as number | null;
  const expected = isTradingDay(from + 12 * 3600) && first != null && from > Math.floor((first - BRT) / 86400) * 86400 + BRT;
  const out: SymbolResult[] = [];
  for (const symbol of symbols) {
    const minutes = await minuteCandles(symbol, from, to);
    const { snap, why } = await captureDaily(symbol, day, nowS);
    const checks: Check[] = [];
    if (minutes.length || expected) checks.push(checkRecording(minutes));
    if (minutes.length) {
      checks.push(snap ? checkProfitDay(minutes, snap) : missingSource('profit_dia', `sem os valores do dia do Profit para comparar: ${why}`));
      const mine5 = aggregateMinutes(minutes, '5m');
      checks.push(await vsYahoo5m(symbol, day, mine5), await vsBrapi5m(symbol, from, to, mine5));
    }
    if (snap) checks.push(await vsYahooDay(symbol, day, snap), await vsBrapiDay(symbol, from, to, snap));
    if (!checks.length) continue; // nada gravado nem informado neste dia: nada a conferir
    await saveChecks(day, symbol, checks, nowS);
    out.push({ day, symbol, verdict: worst(checks.map((c) => c.verdict)), checks });
  }
  return out;
}

async function vsYahoo5m(symbol: string, day: string, mine: Candle[]): Promise<Check> {
  try {
    const ref = (await yfCandles(symbol, '5m')).filter((c) => brDayOf(c.time) === day);
    return ref.length ? checkCandles('yf_5m', compareCandles(mine, ref)) : missingSource('yf_5m', 'o yfinance não tem candles de 5 min deste dia (guarda só os últimos 60 dias)');
  } catch (e) { return missingSource('yf_5m', `yfinance indisponível: ${errText(e)}`); }
}

async function vsBrapi5m(symbol: string, from: number, to: number, mine: Candle[]): Promise<Check> {
  const ref = await cached(symbol, '5m', from, to);
  return ref.length ? checkCandles('brapi_5m', compareCandles(mine, ref)) : missingSource('brapi_5m', 'a brapi não tem candles de 5 min deste dia guardados (só os papéis com aba nesse timeframe são sincronizados)');
}

async function vsYahooDay(symbol: string, day: string, snap: DaySnap): Promise<Check> {
  try {
    const ref = (await yfCandles(symbol, '1d')).find((c) => brDayOf(c.time) === day);
    return ref ? checkDay('yf_dia', snap, ref) : missingSource('yf_dia', 'o yfinance ainda não tem o candle diário deste dia');
  } catch (e) { return missingSource('yf_dia', `yfinance indisponível: ${errText(e)}`); }
}

async function vsBrapiDay(symbol: string, from: number, to: number, snap: DaySnap): Promise<Check> {
  const ref = (await cached(symbol, '1d', from, to))[0];
  return ref ? checkDay('brapi_dia', snap, ref) : missingSource('brapi_dia', 'a brapi não tem o candle diário deste dia guardado');
}

/**
 * Dias que ainda precisam de conferência (os últimos 7): dia útil, já fechado, com algo para conferir
 * (minutos gravados, ou o Profit ainda guarda os valores do dia) e sem conferência feita depois do fechamento.
 */
export async function pendingDays(nowS = Date.now() / 1000): Promise<string[]> {
  await ensureSchema();
  const out: string[] = [];
  const today = brDayOf(nowS);
  for (let back = 0; back < 7; back++) {
    const day = brDayOf(dayStart(today) - back * 86400 + 12 * 3600);
    if (!isTradingDay(dayStart(day) + 12 * 3600) || nowS < closeOf(day)) continue;
    const done = (await pool.query(`SELECT 1 FROM data_check WHERE day=$1 AND checked_at >= to_timestamp($2) LIMIT 1`, [day, closeOf(day)])).rowCount;
    if (done) continue;
    const from = dayStart(day);
    const minutes = (await pool.query(`SELECT 1 FROM rtd_minute WHERE ts >= to_timestamp($1) AND ts < to_timestamp($2) LIMIT 1`, [from, from + 86400])).rowCount;
    const readable = nowS < readableUntil(day) && (await pool.query(`SELECT 1 FROM live_quotes WHERE received_at >= to_timestamp($1) LIMIT 1`, [closeOf(day)])).rowCount;
    if (minutes || readable) out.push(day);
  }
  return out.reverse();
}

// ------------------------------------------------------------------ leitura para a tela e para os estudos

export type Coverage = { symbol: string; days: number; minutes: number; firstDay: string | null; lastDay: string | null; todayMinutes: number };
export type DayResult = { day: string; symbol: string; verdict: Verdict; checks: { kind: string; verdict: Verdict; detail: string }[] };

export async function coverage(nowS = Date.now() / 1000): Promise<Coverage[]> {
  await ensureSchema();
  const today = dayStart(brDayOf(nowS));
  const { rows } = await pool.query(
    `SELECT symbol, count(*)::int AS minutes,
            count(DISTINCT (ts AT TIME ZONE 'America/Sao_Paulo')::date)::int AS days,
            to_char(min(ts AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS first_day,
            to_char(max(ts AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS last_day,
            count(*) FILTER (WHERE ts >= to_timestamp($1))::int AS today
       FROM rtd_minute GROUP BY symbol ORDER BY symbol`, [today]);
  return rows.map((r) => ({ symbol: r.symbol, days: r.days, minutes: r.minutes, firstDay: r.first_day, lastDay: r.last_day, todayMinutes: r.today }));
}

/** O pregão mais recente que já fechou (o dia que a conferência pode olhar agora). */
export function lastClosedDay(nowS = Date.now() / 1000): string {
  for (let back = 0; back < 10; back++) {
    const day = brDayOf(nowS - back * 86400);
    if (isTradingDay(dayStart(day) + 12 * 3600) && nowS >= closeOf(day)) return day;
  }
  return brDayOf(nowS);
}

/** Resultados dos últimos `limit` dias com conferência, do mais novo ao mais antigo. */
export async function latestChecks(limit = 15): Promise<DayResult[]> {
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT to_char(day,'YYYY-MM-DD') AS day, symbol, kind, verdict, detail FROM data_check
      WHERE day IN (SELECT DISTINCT day FROM data_check ORDER BY day DESC LIMIT $1)
      ORDER BY day DESC, symbol, kind`, [limit]);
  const by = new Map<string, DayResult>();
  for (const r of rows) {
    const k = `${r.day}|${r.symbol}`;
    const e = by.get(k) ?? by.set(k, { day: r.day, symbol: r.symbol, verdict: 'sem_dados', checks: [] }).get(k)!;
    e.checks.push({ kind: r.kind, verdict: r.verdict, detail: r.detail });
  }
  return [...by.values()].map((e) => ({ ...e, verdict: worst(e.checks.map((c) => c.verdict)) }));
}

/** Dias (AAAA-MM-DD) de um papel cuja conferência deu "ruim": ficam fora dos estudos. */
export async function badDays(symbol: string): Promise<Set<string>> {
  await ensureSchema();
  const { rows } = await pool.query(`SELECT DISTINCT to_char(day,'YYYY-MM-DD') AS day FROM data_check WHERE symbol=$1 AND verdict='ruim'`, [symbol]);
  return new Set(rows.map((r) => r.day));
}

/**
 * Candles do Profit para os estudos: tudo o que a ponte gravou no timeframe, sem os dias cuja conferência deu "ruim".
 * (O limite de 120 mil minutos gravados vale por papel: cerca de 250 pregões.)
 */
export async function profitStudyCandles(symbol: string, tf: Timeframe): Promise<{ candles: Candle[]; days: number; firstDay: string | null; excludedBad: number }> {
  const all = await profitCandles(symbol, tf, Number.MAX_SAFE_INTEGER).catch(() => [] as Candle[]);
  const bad = await badDays(symbol);
  const candles = all.filter((c) => !bad.has(brDayOf(c.time)));
  const days = new Set(candles.map((c) => brDayOf(c.time)));
  return { candles, days: days.size, firstDay: candles.length ? brDayOf(candles[0].time) : null, excludedBad: new Set(all.map((c) => brDayOf(c.time))).size - days.size };
}

/**
 * O papel entrou na lista do Profit depois da abertura, ou saiu dela: a gravação daquele dia é parcial de propósito, e
 * avisar seria alarme falso (o dia continua "ruim" e fora dos estudos). Sem nada em bridge_symbols (ponte antiga), avisa.
 */
const PARTIAL = `EXISTS (SELECT 1 FROM bridge_symbols) AND NOT EXISTS (
  SELECT 1 FROM bridge_symbols b WHERE b.symbol = d.symbol AND b.since < (d.day + time '10:05') AT TIME ZONE 'America/Sao_Paulo')`;

/**
 * Avisa no Telegram, só de quem tem Telegram configurado, os dias (dos últimos 7) com conferência "ruim". Um aviso por
 * usuário por rodada, com todos os dias/papéis novos; `signal_sent` impede repetir (e é liberado se o envio falhar).
 * Lança erro se algum envio falhar, para a tarefa aparecer com problema e tentar de novo.
 */
export async function sendDataAlerts(send: (chatId: string, text: string) => Promise<boolean>, nowS = Date.now() / 1000) {
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT to_char(d.day,'YYYY-MM-DD') AS day, d.symbol, d.kind, d.detail FROM data_check d
      WHERE d.verdict='ruim' AND d.day >= $1::date AND NOT (${PARTIAL}) ORDER BY d.day, d.symbol, d.kind`, [brDayOf(nowS - 7 * 86400)]);
  if (!rows.length) return;
  const groups = new Map<string, BadGroup>();
  for (const r of rows) {
    const g = groups.get(`${r.day}|${r.symbol}`) ?? groups.set(`${r.day}|${r.symbol}`, { day: r.day, symbol: r.symbol, checks: [] }).get(`${r.day}|${r.symbol}`)!;
    g.checks.push({ kind: r.kind, detail: r.detail });
  }
  const users = (await pool.query('SELECT id, telegram_chat_id FROM users WHERE telegram_chat_id IS NOT NULL')).rows;
  let failed = 0;
  for (const u of users) {
    const fresh: [string, BadGroup][] = [];
    for (const [k, g] of groups) {
      const key = `dados|${k}`;
      if ((await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, key])).rowCount) fresh.push([key, g]);
    }
    if (!fresh.length) continue;
    const sent = await send(u.telegram_chat_id, badMessage(fresh.map(([, g]) => g))).catch((e) => { console.error('aviso dos dados', u.id, e.message); return false; });
    if (!sent) { failed++; await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key = ANY($2)', [u.id, fresh.map(([k]) => k)]); }
  }
  if (failed) throw new Error(`aviso dos dados do Profit não enviado a ${failed} usuário(s)`);
}
