import { pool } from './db';
import { getCandles } from './candles';
import { INDICATORS } from './indicators';
import { cacheSymbol } from './markets';
import type { Candle } from './types';
import { closedCount } from './journal';
import { advance, checkDue, type Robot, type RobotEvent } from './robot';

const COLUMNS = `id, user_id AS "userId", market, env, symbol, timeframe, indicator, capital, stop_pct AS "stopPct", gain_pct AS "gainPct", step, status, state,
  extract(epoch from created_at)::float8 AS "createdAt", extract(epoch from stopped_at)::float8 AS "stoppedAt"`;

type Row = Robot & { userId: number; step: number };

export async function listRobots(userId: number): Promise<Robot[]> {
  return (await pool.query(`SELECT ${COLUMNS} FROM robots WHERE user_id=$1 ORDER BY status, created_at DESC`, [userId])).rows;
}
export async function getRobot(userId: number, id: number): Promise<Row | null> {
  return (await pool.query(`SELECT ${COLUMNS} FROM robots WHERE user_id=$1 AND id=$2`, [userId, id])).rows[0] ?? null;
}

const BEFORE = 60, MAX_CANDLES = 5000; // contexto antes da primeira operação e teto do que vai para a tela

/** Candles guardados desde um pouco antes da primeira operação (ou da criação) do robô. */
export async function robotCandles(r: Robot): Promise<Candle[]> {
  const from = Math.min(r.createdAt, r.state.trades[0]?.entryTime ?? Infinity, r.state.position?.entryTime ?? Infinity);
  const select = 'SELECT extract(epoch from ts)::float8 AS time, open, high, low, close, volume FROM candles WHERE symbol=$1 AND timeframe=$2';
  const { rows } = await pool.query(
    `SELECT * FROM ((${select} AND ts < to_timestamp($3) ORDER BY ts DESC LIMIT ${BEFORE})
       UNION ALL (${select} AND ts >= to_timestamp($3) ORDER BY ts DESC LIMIT ${MAX_CANDLES})) x ORDER BY time`,
    [cacheSymbol(r.market, r.symbol, r.env === 'testnet'), r.timeframe, from]);
  return rows;
}

// Última consulta com dado novo de cada par da B3. Em memória: reiniciar o worker só faz consultar de novo.
const lastRun = new Map<string, number>();

/** Avança os robôs ligados. Só o worker chama (um único escritor), e `notify` recebe cada compra e venda. */
export async function runRobots(notify: (userId: number, robot: Robot, event: RobotEvent) => Promise<void>): Promise<void> {
  const rows: Row[] = (await pool.query(`SELECT ${COLUMNS} FROM robots WHERE status='running'`)).rows;
  const cache = new Map<string, Promise<Awaited<ReturnType<typeof getCandles>> | null>>();
  const nowS = Date.now() / 1000;
  for (const r of rows) {
    try {
      const key = `${r.market}|${r.env}|${r.symbol}|${r.timeframe}`;
      // a Binance não tem cota apertada: segue a cada volta
      if (!cache.has(key) && r.market === 'b3' && !checkDue(lastRun.get(key), r.timeframe, nowS)) continue;
      if (!cache.has(key)) cache.set(key, getCandles(r.symbol, r.timeframe, r.market, r.env).catch((e) => { console.error('robô', key, e.message); return null; }));
      const data = await cache.get(key)!;
      if (!data || data.stale || !data.candles.length) continue; // com dado velho um candle pela metade pareceria fechado
      lastRun.set(key, nowS);
      const { state, events } = advance(r.state, data.candles, closedCount(data.candles, r.timeframe, r.market), INDICATORS[r.indicator].signals(data.candles), r);
      // grava antes de avisar: um aviso perdido é melhor que repetido. Parado nesse meio tempo não volta.
      const saved = await pool.query(`UPDATE robots SET state=$2 WHERE id=$1 AND status='running'`, [r.id, JSON.stringify(state)]);
      if (saved.rowCount) for (const e of events) await notify(r.userId, r, e).catch((err) => console.error('robô aviso', r.id, err.message));
    } catch (e) { console.error('robô', r.id, e); }
  }
}
