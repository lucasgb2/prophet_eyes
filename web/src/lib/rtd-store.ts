import { pool } from './db';
import { ensureSchema } from './schema';
import { marketOpen } from './market';
import { PROFIT_MINUTES, aggregateMinutes, bridgeState, judgeProfit, minuteOf, quoteTime, toMinutes, type BridgeState, type Minute, type Snap, type SyncReport } from './rtd';
import type { Quote } from './quote';
import type { Candle, Timeframe } from './types';
import type { BridgeBrief } from './sources';

/** Guarda as cotações recebidas da ponte: a última de cada papel e os candles de 1 minuto. */
export async function saveSnaps(snaps: Snap[], nowS: number): Promise<{ minutes: number }> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let minutes = 0;
    for (const s of snaps) {
      const trade = quoteTime(s.hor, nowS);
      await client.query(
        `INSERT INTO live_quotes(symbol,price,open,high,low,prev_close,qty,fin,trades,trade_time,received_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,to_timestamp($10),to_timestamp($11))
         ON CONFLICT (symbol) DO UPDATE SET price=EXCLUDED.price,
           open=COALESCE(EXCLUDED.open,live_quotes.open), high=COALESCE(EXCLUDED.high,live_quotes.high),
           low=COALESCE(EXCLUDED.low,live_quotes.low), prev_close=COALESCE(EXCLUDED.prev_close,live_quotes.prev_close),
           qty=COALESCE(EXCLUDED.qty,live_quotes.qty), fin=COALESCE(EXCLUDED.fin,live_quotes.fin),
           trades=COALESCE(EXCLUDED.trades,live_quotes.trades), trade_time=EXCLUDED.trade_time, received_at=EXCLUDED.received_at`,
        [s.symbol, s.last, s.open, s.high, s.low, s.prevClose, s.qty, s.fin, s.trades, trade, nowS]);
      // sem a hora do último negócio não dá para saber a que minuto o preço pertence (ex.: pré-abertura)
      if (trade == null) continue;
      await client.query(
        `INSERT INTO rtd_minute(symbol,ts,open,high,low,close,qty,fin,trades)
         VALUES ($1,to_timestamp($2),$3,$3,$3,$3,$4,$5,$6)
         ON CONFLICT (symbol,ts) DO UPDATE SET high=GREATEST(rtd_minute.high,EXCLUDED.high),
           low=LEAST(rtd_minute.low,EXCLUDED.low), close=EXCLUDED.close,
           qty=COALESCE(EXCLUDED.qty,rtd_minute.qty), fin=COALESCE(EXCLUDED.fin,rtd_minute.fin),
           trades=COALESCE(EXCLUDED.trades,rtd_minute.trades)`,
        [s.symbol, minuteOf(trade), s.last, s.qty, s.fin, s.trades]);
      minutes++;
    }
    await client.query(
      `INSERT INTO heartbeats(name,ok_at) VALUES ('ponte-profit', now()) ON CONFLICT (name) DO UPDATE SET ok_at=now()`);
    await client.query('COMMIT');
    return { minutes };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

/**
 * Guarda quais papéis a ponte acompanha (os que saíram da lista saem daqui). `since` é desde quando está na lista.
 * Com o Profit fechado o relatório vem sem os recusados: vale o que já se sabia.
 */
export async function saveSync(r: SyncReport): Promise<void> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM bridge_symbols WHERE NOT (symbol = ANY($1))', [r.listed]);
    await client.query('INSERT INTO bridge_symbols(symbol) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [r.listed]);
    if (r.refused) await client.query('UPDATE bridge_symbols SET refused = (symbol = ANY($1)) WHERE refused <> (symbol = ANY($1))', [r.refused]);
    if (!r.profit) await client.query(`INSERT INTO heartbeats(name,ok_at) VALUES ('ponte-espera', now()) ON CONFLICT (name) DO UPDATE SET ok_at=now()`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

/** Estado da ponte e os papéis em sincronia com o Profit. */
export async function bridgeSync(nowS = Date.now() / 1000): Promise<{ bridge: BridgeState; seenAgoS: number | null; symbols: { symbol: string; refused: boolean }[] }> {
  await ensureSchema();
  const beats = (await pool.query(`SELECT name, extract(epoch from ok_at)::float8 AS t FROM heartbeats WHERE name IN ('ponte-profit','ponte-espera')`)).rows;
  const at = (name: string): number | null => beats.find((b) => b.name === name)?.t ?? null;
  const sent = at('ponte-profit');
  const { rows } = await pool.query('SELECT symbol, refused FROM bridge_symbols ORDER BY symbol');
  return { bridge: bridgeState(sent, at('ponte-espera'), nowS), seenAgoS: sent == null ? null : Math.max(0, Math.round(nowS - sent)), symbols: rows };
}

/**
 * Preço atual vindo do Profit. Se a ponte não está entregando, LANÇA o motivo (a tela mostra), e quem chamou
 * decide se vai para outra fonte (automático) ou mostra o erro ("Só Profit", que usa `lenient`: ver judgeProfit).
 */
export async function profitQuote(symbol: string, nowS = Date.now() / 1000, lenient = false): Promise<Quote> {
  await ensureSchema();
  const r = (await pool.query(
    `SELECT price, prev_close, extract(epoch from received_at)::float8 AS received, extract(epoch from trade_time)::float8 AS trade
       FROM live_quotes WHERE symbol=$1`, [symbol])).rows[0];
  const { bridge, symbols } = await bridgeSync(nowS);
  const mine = symbols.find((s) => s.symbol === symbol);
  const verdict = judgeProfit(r && { receivedS: r.received, tradeS: r.trade }, nowS, marketOpen(nowS), lenient, { bridge, listed: !!mine, refused: !!mine?.refused });
  if (!verdict.ok) throw new Error(verdict.reason);
  const prev = r.prev_close;
  return { symbol, price: r.price, previousClose: prev, changePct: prev ? (r.price / prev - 1) * 100 : null, source: 'profit',
    fetchedAt: Math.floor(r.received), tradeAt: r.trade, note: verdict.note };
}

/** Candles de 1 a 60 min montados com o que a ponte gravou. Sem histórico anterior à ponte: o primeiro candle diz desde quando. */
export async function profitCandles(symbol: string, tf: Timeframe, limit = 5000): Promise<Candle[]> {
  if (!PROFIT_MINUTES[tf]) throw new Error(`só tem candles de minuto (1m a 60m): não há histórico ${tf}. Para esse timeframe use Automático ou Só APIs`);
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, qty, fin, trades
       FROM rtd_minute WHERE symbol=$1 ORDER BY ts DESC LIMIT 120000`, [symbol]);
  if (!rows.length) throw new Error(`ainda não há candles de ${symbol} gravados pela ponte (ela só grava os papéis da lista de RTD do Profit, com o pregão aberto)`);
  return aggregateMinutes(toMinutes((rows as MinuteRows).reverse()), tf).slice(-limit);
}

export type MinuteRows = { time: number; open: number; high: number; low: number; close: number; qty: number | null; fin: number | null; trades: number | null }[];

/** Candles de 1 minuto guardados de um papel, do mais antigo ao mais novo. */
export async function minuteCandles(symbol: string, fromS: number, toS: number): Promise<Minute[]> {
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, qty, fin, trades
       FROM rtd_minute WHERE symbol=$1 AND ts >= to_timestamp($2) AND ts < to_timestamp($3) ORDER BY ts`, [symbol, fromS, toS]);
  return toMinutes(rows as MinuteRows);
}

export type BridgeStatus = {
  connected: boolean; seenAgoS: number | null;
  symbols: { symbol: string; price: number; receivedAgoS: number; tradeAt: number | null; minutesToday: number; last: Minute | null }[];
};

/** Estado da ponte para a tela: se está enviando e o que já chegou hoje. */
export async function bridgeStatus(nowS = Date.now() / 1000): Promise<BridgeStatus> {
  await ensureSchema();
  const beat = (await pool.query(`SELECT extract(epoch from ok_at)::float8 AS t FROM heartbeats WHERE name='ponte-profit'`)).rows[0];
  const seenAgoS = beat?.t == null ? null : Math.max(0, Math.round(nowS - beat.t));
  const live = (await pool.query(
    `SELECT symbol, price, extract(epoch from received_at)::float8 AS received, extract(epoch from trade_time)::float8 AS trade
       FROM live_quotes ORDER BY symbol`)).rows;
  const dayStart = Math.floor((nowS - 3 * 3600) / 86400) * 86400 + 3 * 3600; // 00:00 de Brasília
  const symbols = [];
  for (const q of live) {
    const mins = await minuteCandles(q.symbol, dayStart, dayStart + 86400);
    symbols.push({ symbol: q.symbol, price: q.price, receivedAgoS: Math.max(0, Math.round(nowS - q.received)), tradeAt: q.trade, minutesToday: mins.length, last: mins.at(-1) ?? null });
  }
  return { connected: seenAgoS != null && seenAgoS <= 30, seenAgoS, symbols };
}

/** Resumo leve da ponte para a barra de status (sem contar os candles de cada papel). */
export async function bridgeBrief(nowS = Date.now() / 1000): Promise<BridgeBrief> {
  const { bridge, seenAgoS, symbols } = await bridgeSync(nowS);
  const live = (await pool.query(`SELECT symbol, extract(epoch from trade_time)::float8 AS trade FROM live_quotes
    WHERE received_at > now() - interval '1 day' ORDER BY symbol`)).rows;
  return { connected: bridge === 'on', waiting: bridge === 'waiting', seenAgoS, listed: symbols, symbols: live.map((r) => ({ symbol: r.symbol, tradeAt: r.trade })) };
}
