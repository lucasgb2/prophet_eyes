import { pool } from './db';
import { fileDaily } from './b3-daily';
import { ruleCandles } from './candles';
import { INDICATORS } from './indicators';
import { cacheSymbol } from './markets';
import type { Candle } from './types';
import { closedCount } from './journal';
import { marketFor } from './market-index';
import { advance, checkDue, type Robot, type RobotEvent } from './robot';
import { strategyPlan } from './strategy';
import { TEST_COST_PCT } from './strategy-test';

const COLUMNS = `id, user_id AS "userId", market, env, symbol, timeframe, indicator, strategy_id AS "strategyId", strategy_name AS "strategyName", strategy_def AS strategy,
  capital, stop_pct AS "stopPct", gain_pct AS "gainPct", step, status, state,
  extract(epoch from created_at)::float8 AS "createdAt", extract(epoch from stopped_at)::float8 AS "stoppedAt"`;

type Row = Robot & { userId: number; step: number };

export async function listRobots(userId: number): Promise<Robot[]> {
  return (await pool.query(`SELECT ${COLUMNS} FROM robots WHERE user_id=$1 ORDER BY status, created_at DESC`, [userId])).rows;
}
export async function getRobot(userId: number, id: number): Promise<Row | null> {
  return (await pool.query(`SELECT ${COLUMNS} FROM robots WHERE user_id=$1 AND id=$2`, [userId, id])).rows[0] ?? null;
}

/** Avança um robô com os candles do momento. null = falta o BOVA11 de hoje, que a estratégia olha: tenta na próxima volta. */
export async function step(r: Row, candles: Candle[], nowS: number): Promise<ReturnType<typeof advance> | null> {
  const closed = closedCount(candles, r.timeframe, r.market, nowS);
  if (!r.strategy) return advance(r.state, candles, closed, INDICATORS[r.indicator!].signals(candles), r);
  const index = await marketFor(r.strategy, candles[closed - 1], nowS);
  if (index === 'wait') return null;
  const plan = strategyPlan(candles, r.strategy, index);
  return advance(r.state, candles, closed, plan.signal.map(Number), { ...r, costPct: TEST_COST_PCT }, plan);
}

const BEFORE = 60, MAX_CANDLES = 5000; // contexto antes da primeira operação e teto do que vai para a tela

/** Candles guardados desde um pouco antes da primeira operação (ou da criação) do robô. */
export async function robotCandles(r: Robot): Promise<Candle[]> {
  const from = Math.min(r.createdAt, r.state.trades[0]?.entryTime ?? Infinity, r.state.position?.entryTime ?? Infinity);
  const file = r.market === 'b3' && r.timeframe === '1d' ? await fileDaily(r.symbol) : null; // a série em que ele opera
  if (file) { const k = file.candles.findIndex((c) => c.time >= from); return file.candles.slice(Math.max(0, (k < 0 ? file.candles.length : k) - BEFORE)); }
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
  const cache = new Map<string, Promise<Awaited<ReturnType<typeof ruleCandles>> | null>>();
  const nowS = Date.now() / 1000;
  for (const r of rows) {
    try {
      const key = `${r.market}|${r.env}|${r.symbol}|${r.timeframe}`;
      // a Binance não tem cota apertada: segue a cada volta
      if (!cache.has(key) && r.market === 'b3' && !checkDue(lastRun.get(key), r.timeframe, nowS)) continue;
      if (!cache.has(key)) cache.set(key, ruleCandles(r.symbol, r.timeframe, r.market, r.env, nowS).catch((e) => { console.error('robô', key, e.message); return null; }));
      const data = await cache.get(key)!;
      if (!data || data.stale || !data.candles.length) continue; // com dado velho um candle pela metade pareceria fechado
      const next = await step(r, data.candles, nowS);
      if (!next) continue;
      const { state, events } = next;
      lastRun.set(key, nowS);
      // grava antes de avisar: um aviso perdido é melhor que repetido. Parado nesse meio tempo não volta.
      const saved = await pool.query(`UPDATE robots SET state=$2 WHERE id=$1 AND status='running'`, [r.id, JSON.stringify(state)]);
      if (saved.rowCount) for (const e of events) await notify(r.userId, r, e).catch((err) => console.error('robô aviso', r.id, err.message));
    } catch (e) { console.error('robô', r.id, e); }
  }
}
