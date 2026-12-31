import { pool } from './db';
import { ensureSchema } from './schema';
import { fetchCandles } from './brapi';
import { fetchHistory, fetchKlines, type Env } from './binance';
import { MARKETS, cacheSymbol, type MarketId } from './markets';
import { INITIAL_RANGE, firstGapStart, pickRange } from './ranges';
import { marketOpen, needsRefresh } from './market';
import type { Candle, Timeframe } from './types';
import { SourceError, errText, summarize, type Attempt, type SourceId, type SourceMode } from './sources';
import { recordSource } from './source-health';
import { yfCandles } from './yf';
import { profitCandles } from './rtd-store';
import { fileDaily, type FileDaily } from './b3-daily';
import { PERIOD_S } from './next-candle';
import { brDayNo } from './strategy';

const MAX_ROWS = 5000;
const GAP_RECHECK_SEC = 86400; // tenta preencher lacunas no máximo uma vez por dia por papel/timeframe

async function readCache(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const { rows } = await pool.query(
    `SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, volume
       FROM candles WHERE symbol=$1 AND timeframe=$2 ORDER BY ts DESC LIMIT ${MAX_ROWS}`, [symbol, tf]);
  return rows.reverse();
}

async function upsert(symbol: string, tf: Timeframe, c: Candle[]) {
  if (!c.length) return;
  const col = (k: keyof Candle) => c.map((x) => x[k]);
  await pool.query(
    `INSERT INTO candles(symbol,timeframe,ts,open,high,low,close,volume)
     SELECT $1,$2,to_timestamp(t),o,h,l,c,v
       FROM unnest($3::float8[],$4::float8[],$5::float8[],$6::float8[],$7::float8[],$8::float8[]) AS x(t,o,h,l,c,v)
     ON CONFLICT (symbol,timeframe,ts) DO UPDATE
       SET open=EXCLUDED.open, high=EXCLUDED.high, low=EXCLUDED.low, close=EXCLUDED.close, volume=EXCLUDED.volume`,
    [symbol, tf, col('time'), col('open'), col('high'), col('low'), col('close'), col('volume')]);
}

export type Result = {
  candles: Candle[];
  /** Cache mais velho que o prazo porque a fonte falhou. */
  stale: boolean;
  /** De onde vieram os candles que estão na tela. */
  source: SourceId;
  /** Quando esses candles foram buscados na fonte (epoch s); null = não sabemos. */
  syncedAt: number | null;
  /** O que foi tentado e falhou (e o que deu certo no fim), para a tela explicar. */
  tried: Attempt[];
};
const inflight = new Map<string, Promise<Result>>(); // uma busca por vez por papel/timeframe (candles e suggest chegam juntos)

/**
 * Candles com histórico próprio no Postgres. `mode` (só a tela escolhe; robôs e alertas ficam no automático):
 * automático e "Só APIs" usam a brapi com o yfinance de reserva; "Só Profit" usa só os candles de minuto da ponte.
 * A brapi só é chamada quando precisa:
 * - mercado aberto: cache mais velho que o prazo do timeframe;
 * - mercado fechado: só se ainda falta o fechamento do último pregão (ver lib/market.ts);
 * e sempre pedindo só o trecho desde o último candle guardado (ou desde uma lacuna, uma vez por dia). Se ela falhar mas houver
 * cache, devolve o cache (stale). No diário da B3, os pregões encerrados vêm do arquivo oficial (`loadDaily`).
 */
export function getCandles(symbolRaw: string, tf: Timeframe, market: MarketId = 'b3', env: Env = 'production', mode: SourceMode = 'auto'): Promise<Result> {
  const symbol = symbolRaw.toUpperCase();
  const key = `${market}|${env}|${symbol}|${tf}|${market === 'b3' ? mode : 'x'}`;
  let p = inflight.get(key);
  if (!p) {
    p = (market === 'b3' && mode === 'profit' ? loadProfit(symbol, tf) : load(symbol, tf, market, env)).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/**
 * Candles para robôs e avisos. No diário da B3, só pregões encerrados do arquivo oficial: um robô por papel consultando a brapi
 * acabaria com a cota, e assim ele opera sobre a mesma série do teste. No resto (e se o arquivo atrasar), a busca normal.
 */
export async function ruleCandles(symbol: string, tf: Timeframe, market: MarketId, env: Env = 'production', nowS = Date.now() / 1000): Promise<Pick<Result, 'candles' | 'stale'>> {
  const file = market === 'b3' && tf === '1d' ? await fileDaily(symbol, nowS) : null;
  return file && !file.late ? { candles: file.candles, stale: false } : getCandles(symbol, tf, market, env);
}

const LONG_TTL_MS = 300_000, long = new Map<string, { at: number; got: Promise<unknown> }>();
/** Guarda uma busca por uns minutos: o destaque, a fila de testes e o gráfico das operações usam a mesma. */
function remember<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  for (const [k, v] of long) if (now - v.at > LONG_TTL_MS) long.delete(k);
  const hit = long.get(key);
  if (hit) return hit.got as Promise<T>;
  const got = load();
  long.set(key, { at: now, got });
  got.catch(() => long.delete(key)); // a falha não fica guardada
  return got;
}

/**
 * Candles para testar uma regra em um papel: a série mais longa que o app consegue, inteira de uma fonte só. No diário da B3, o arquivo
 * oficial (mesmo de quem já saiu da bolsa). No intradiário a brapi entrega de dias a um mês por vez; o yfinance, de 8 pregões (1m) a
 * quase 3 anos (60m). Na Binance, 20 mil candles.
 */
export async function testCandles(symbolRaw: string, tf: Timeframe, market: MarketId): Promise<Candle[]> {
  const symbol = symbolRaw.toUpperCase();
  const file = market === 'b3' && tf === '1d' ? await fileDaily(symbol) : null;
  if (file) return file.candles;
  if (market === 'binance' || PERIOD_S[tf] < 86400) {
    const far = remember(`${market}|${symbol}|${tf}`, () => (market === 'binance' ? fetchHistory(symbol, tf) : yfCandles(symbol, tf)));
    const [own, other] = await Promise.all([readCache(cacheSymbol(market, symbol, false), tf), far.catch((): Candle[] => [])]);
    if (own.length || other.length) return other.length >= own.length ? other : own;
  }
  return (await getCandles(symbol, tf, market)).candles;
}

/** "Só Profit": os candles de minuto que a ponte gravou, agrupados no timeframe pedido. */
async function loadProfit(symbol: string, tf: Timeframe): Promise<Result> {
  try {
    const candles = await profitCandles(symbol, tf);
    return { candles, stale: false, source: 'profit', syncedAt: Date.now() / 1000, tried: [{ source: 'profit', ok: true }] };
  } catch (e) {
    const error = errText(e);
    throw new SourceError(`Profit: ${error}`, [{ source: 'profit', ok: false, error }]);
  }
}

/** Trecho da brapi desde `from` (null: a janela inicial do timeframe). */
async function fromBrapi(symbol: string, tf: Timeframe, from: number | null): Promise<Candle[]> {
  const range = pickRange(tf, from);
  try { return await fetchCandles(symbol, tf, range); }
  catch (e: any) {
    // 400 num trecho incremental: tenta a janela inicial do timeframe antes de desistir
    if (e?.status === 400 && range !== INITIAL_RANGE[tf].range) return fetchCandles(symbol, tf);
    throw e;
  }
}
/** Falha da brapi ou da Binance, para a barra de status. Timeframe fora do plano e papel que não existe não são falha dela. */
function apiFailed(source: SourceId, e: any): Attempt {
  const error = errText(e);
  if (!e?.planBlocked && e?.status !== 404) recordSource(source, false, error);
  return { source, ok: false, error };
}
/** Falha do yfinance. Se ele respondeu que não tem o papel, está no ar. */
function yahooFailed(e: unknown): Attempt {
  const error = errText(e);
  if (!/sem candles|não trouxe candles/.test(error)) recordSource('yfinance', false, error);
  return { source: 'yfinance', ok: false, error };
}

type Recent = { candles: Candle[]; tried: Attempt[]; at: number };
/** Pregões depois do arquivo da B3: da brapi (ficam no banco) ou, se ela falhar, do yfinance (só em memória, ver `fallbackYahoo`). Não rejeita. */
async function fetchRecent(symbol: string, day: number): Promise<Recent> {
  const after = (c: Candle[]) => c.filter((x) => brDayNo(x.time) > brDayNo(day)), at = Date.now() / 1000, tried: Attempt[] = [];
  try {
    const candles = after(await fromBrapi(symbol, '1d', day));
    await upsert(symbol, '1d', candles);
    await pool.query(`INSERT INTO candle_sync(symbol,timeframe) VALUES ($1,'1d') ON CONFLICT (symbol,timeframe) DO UPDATE SET synced_at=now()`, [symbol]);
    recordSource('brapi', true);
    return { candles, tried: [{ source: 'brapi', ok: true }], at };
  } catch (e) { tried.push(apiFailed('brapi', e)); }
  try {
    const candles = after(await yfCandles(symbol, '1d'));
    recordSource('yfinance', true);
    return { candles, tried: [...tried, { source: 'yfinance', ok: true }], at };
  } catch (e) { return { candles: [], tried: [...tried, yahooFailed(e)], at }; }
}

/**
 * Diário de um papel da B3. Os pregões encerrados vêm do arquivo oficial, com todo o histórico; só os que vieram depois dele (o de hoje)
 * são pedidos à brapi ou ao yfinance. Com o mercado fechado e o arquivo em dia, ninguém é consultado.
 */
async function loadDaily(file: FileDaily): Promise<Result> {
  const symbol = file.codes[file.codes.length - 1];
  const joined = (recent: Candle[], over: Partial<Result> = {}): Result => ({ candles: [...file.candles, ...recent], stale: false, source: 'b3', syncedAt: null, tried: [], ...over });
  if (file.ended || (file.complete && !marketOpen(Date.now() / 1000))) return joined([]);
  const synced = (await pool.query(`SELECT extract(epoch from synced_at)::float8 AS at FROM candle_sync WHERE symbol=$1 AND timeframe='1d'`, [symbol])).rows[0]?.at ?? null;
  const kept = () => pool.query<Candle>(
    `SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, volume FROM candles WHERE symbol=$1 AND timeframe='1d' AND ts > to_timestamp($2) ORDER BY ts`, [symbol, file.day]).then((r) => r.rows);
  if (!needsRefresh('1d', synced)) return joined(await kept(), { syncedAt: synced, tried: [{ source: 'brapi', ok: true }] });
  const got = await remember(`recente|${symbol}|${file.day}`, () => fetchRecent(symbol, file.day));
  return got.tried.some((a) => a.ok) ? joined(got.candles, { syncedAt: got.at, tried: got.tried }) : joined(await kept(), { stale: true, tried: got.tried });
}

async function load(sym: string, tf: Timeframe, market: MarketId, env: Env): Promise<Result> {
  const primary: SourceId = market === 'binance' ? 'binance' : 'brapi';
  await ensureSchema();
  const file = market === 'b3' && tf === '1d' ? await fileDaily(sym) : null;
  if (file) return loadDaily(file);
  const symbol = cacheSymbol(market, sym, env === 'testnet'); // chave no banco (B3: código puro; Binance: BINANCE:BTCUSDT)
  const cached = await readCache(symbol, tf);
  const sync = (await pool.query(
    `SELECT extract(epoch from synced_at)::float8 AS synced,
            extract(epoch from now()-gap_checked_at)::float8 AS gap_age
       FROM candle_sync WHERE symbol=$1 AND timeframe=$2`, [symbol, tf])).rows[0];
  if (cached.length && sync && !needsRefresh(tf, sync.synced, undefined, MARKETS[market].alwaysOpen)) return { candles: cached, stale: false, source: primary, syncedAt: sync.synced, tried: [] };

  try {
    const last = cached.length ? cached[cached.length - 1].time : null;
    const gap = cached.length && (sync?.gap_age == null || sync.gap_age > GAP_RECHECK_SEC) ? firstGapStart(cached.map((c) => c.time), tf) : null;
    const from = last == null ? null : gap != null ? Math.min(last, gap) : last;
    const fresh = market === 'binance' ? await fetchKlines(sym, tf, { fromSec: from, env }) : await fromBrapi(sym, tf, from);
    await upsert(symbol, tf, fresh);
    await pool.query(
      `INSERT INTO candle_sync(symbol,timeframe,gap_checked_at) VALUES ($1,$2,now())
       ON CONFLICT (symbol,timeframe) DO UPDATE SET synced_at=now(),
         gap_checked_at = CASE WHEN $3 THEN now() ELSE candle_sync.gap_checked_at END`,
      [symbol, tf, gap != null || !cached.length]);
    recordSource(primary, true);
    return { candles: await readCache(symbol, tf), stale: false, source: primary, syncedAt: Date.now() / 1000, tried: [{ source: primary, ok: true }] };
  } catch (e) {
    const tried = [apiFailed(primary, e)];
    if (cached.length) return { candles: cached, stale: true, source: primary, syncedAt: sync?.synced ?? null, tried };
    if (market === 'b3') return fallbackYahoo(sym, tf, tried); // papel novo e a brapi falhou: o yfinance cobre, sem gravar no cache
    throw new SourceError(summarize(tried), tried);
  }
}

/**
 * Reserva da brapi para um papel que ainda não tem cache. Os candles do yfinance NÃO vão para o banco: as duas
 * fontes não batem exatamente (horário e arredondamento), e misturar as séries criaria candles inconsistentes.
 */
async function fallbackYahoo(sym: string, tf: Timeframe, tried: Attempt[]): Promise<Result> {
  try {
    const candles = await yfCandles(sym, tf);
    recordSource('yfinance', true);
    return { candles, stale: false, source: 'yfinance', syncedAt: Date.now() / 1000, tried: [...tried, { source: 'yfinance', ok: true }] };
  } catch (e) {
    const all = [...tried, yahooFailed(e)];
    throw new SourceError(summarize(all), all);
  }
}
