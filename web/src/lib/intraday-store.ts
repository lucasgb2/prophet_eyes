/** Guarda os candles de 5 minutos (tabela intraday_5m). Só o worker escreve, uma vez por pregão, depois que sai o arquivo da B3. */
import { dailyRows } from './b3-daily';
import { pool } from './db';
import { sessionsOf, TOP } from './intraday';
import { brDayNo } from './strategy';
import { yfCandles } from './yf';

const PAUSE_MS = 1500; // entre um papel e outro, para não pesar no Yahoo

/** papers: quantos se acompanham; saved: linhas novas; failed: papéis que ficaram sem o último pregão. */
export type IntradayPass = { papers: number; tried: number; saved: number; failed: string[] };

/**
 * As mais negociadas nos últimos 20 pregões e as que já vinham sendo guardadas, para a série de quem sai da lista não ter buraco. Só quem
 * negociou no último pregão: um código que acabou não tem mais o que buscar. `has`: já tem o último pregão.
 */
async function targets(): Promise<{ symbol: string; has: boolean }[]> {
  return (await pool.query(
    `WITH last AS (SELECT max(ts) AS d FROM scan_daily),
          live AS (SELECT symbol, d, row_number() OVER (ORDER BY sum(financial) DESC) AS k FROM scan_daily, last
                    WHERE kind='A' AND ts > d - interval '30 days' GROUP BY symbol, d HAVING max(ts)=d)
     SELECT symbol, EXISTS (SELECT 1 FROM intraday_5m i WHERE i.symbol=live.symbol AND i.ts >= d AND i.ts < d + interval '1 day') AS has FROM live
      WHERE k <= $1 OR symbol IN (SELECT DISTINCT symbol FROM intraday_5m WHERE ts > now() - interval '90 days') ORDER BY k`, [TOP])).rows;
}

/** Busca um papel e guarda os pregões que faltam ou que agora vieram mais completos. Devolve as linhas novas. */
async function savePaper(symbol: string): Promise<number> {
  const candles = await yfCandles(symbol, '5m'), { rows, codes } = await dailyRows(symbol);
  const { good, bad } = sessionsOf(candles, new Map(rows.map((r) => [brDayNo(r.time), r])));
  if (bad.length) console.error('5 minutos', symbol, `${bad.length} pregões não batem com o arquivo da B3 e ficaram de fora`);
  const have = new Map((await pool.query<{ key: string; n: number }>(
    `SELECT symbol || floor((extract(epoch from ts) - 10800) / 86400) AS key, count(*)::int AS n FROM intraday_5m WHERE symbol = ANY($1) AND ts >= to_timestamp($2) GROUP BY 1`,
    [codes, candles[0].time])).rows.map((r) => [r.key, r.n]));
  const fresh = good.filter((s) => s.candles.length > (have.get(`${s.symbol}${s.day}`) ?? 0)).flatMap((s) => s.candles.map((c) => ({ ...c, symbol: s.symbol })));
  if (!fresh.length) return 0;
  return (await pool.query(
    `INSERT INTO intraday_5m(symbol,ts,open,high,low,close,volume)
     SELECT s,to_timestamp(t),o,h,l,c,v FROM unnest($1::text[],$2::float8[],$3::real[],$4::real[],$5::real[],$6::real[],$7::float8[]) AS x(s,t,o,h,l,c,v) ON CONFLICT DO NOTHING`,
    (['symbol', 'time', 'open', 'high', 'low', 'close', 'volume'] as const).map((k) => fresh.map((r) => r[k])))).rowCount ?? 0;
}

/** Comprime os meses encerrados (o mais novo deles de novo, se recebeu linhas depois). Sem TimescaleDB, não há o que fazer. */
async function pack() {
  const chunks: string[] = await pool.query(
    `SELECT format('%I.%I', chunk_schema, chunk_name) AS chunk FROM timescaledb_information.chunks
      WHERE hypertable_name='intraday_5m' AND range_end < now() AND (NOT is_compressed OR range_end > now() - interval '100 days') ORDER BY range_start`)
    .then((r) => r.rows.map((x) => x.chunk), () => []);
  for (const c of chunks) await pool.query('SELECT compress_chunk($1::regclass, if_not_compressed => true)', [c]);
}

/** Põe em dia os papéis que ainda não têm o último pregão. Sem nenhum pendente, não chama o Yahoo. */
export async function saveIntraday(pauseMs = PAUSE_MS): Promise<IntradayPass> {
  const all = await targets(), due = all.filter((t) => !t.has), failed: string[] = [];
  let saved = 0;
  for (const { symbol } of due) {
    try { saved += await savePaper(symbol); }
    catch (e) { console.error('5 minutos', symbol, (e as Error).message); }
    await new Promise((r) => setTimeout(r, pauseMs));
  }
  if (due.length) {
    await pack();
    const still = new Set((await targets()).filter((t) => !t.has).map((t) => t.symbol));
    failed.push(...due.map((t) => t.symbol).filter((s) => still.has(s)));
  }
  return { papers: all.length, tried: due.length, saved, failed };
}
