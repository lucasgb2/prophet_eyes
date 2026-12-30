import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { ruleCandles } from '@/lib/candles';
import { availableOn, INDICATOR_IDS } from '@/lib/indicators';
import { marketOf, validSymbol } from '@/lib/markets';
import { envOf } from '@/lib/binance';
import { TIMEFRAMES } from '@/lib/types';
import { closedCount } from '@/lib/journal';
import { initialState, MAX_ROBOTS, stopRobot } from '@/lib/robot';
import { getRobot, listRobots } from '@/lib/robot-store';
import { unfit, warmup } from '@/lib/strategy';
import { getStrategy } from '@/lib/strategy-store';
import { TEST_COST_PCT } from '@/lib/strategy-test';

export const dynamic = 'force-dynamic';

const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
const pos = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

export const GET = wrap(async (_req, uid) => NextResponse.json(await listRobots(uid)));

/**
 * Liga um robô em um papel. Ele segue um indicador (`indicator`, com stop loss e stop gain opcionais) ou uma estratégia
 * (`strategyId`, que traz as próprias saídas e fica copiada no robô).
 */
export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const market = marketOf(b.market), symbol = String(b.symbol ?? '').toUpperCase(), tf = b.timeframe;
  if (!market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(tf)) return bad('papel ou timeframe inválido');
  const strategy = Number.isInteger(b.strategyId) ? await getStrategy(uid, b.strategyId) : null;
  if (strategy) { const no = unfit(strategy.def, market, tf); if (no) return bad(no); }
  else if (b.strategyId != null) return bad('estratégia não encontrada');
  else if (!INDICATOR_IDS.includes(b.indicator)) return bad('indicador inválido');
  else if (!availableOn(b.indicator, tf)) return bad('o VWAP só funciona em timeframes de minutos');
  if (!pos(b.capital)) return bad('informe o valor a simular');
  const stopPct = strategy ? null : b.stopPct ?? null, gainPct = strategy ? null : b.gainPct ?? null;
  if (stopPct != null && (!pos(stopPct) || stopPct >= 100)) return bad('stop loss % inválido');
  if (gainPct != null && !pos(gainPct)) return bad('stop gain % inválido');
  const env = market === 'binance' ? envOf(b.env) : 'production', rules = strategy && JSON.stringify(strategy.def);
  const { n, same } = (await pool.query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE status='running' AND strategy_def=$2::jsonb AND market=$3 AND env=$4 AND symbol=$5 AND timeframe=$6)::int AS same FROM robots WHERE user_id=$1`,
    [uid, rules, market, env, symbol, tf])).rows[0];
  if (same) return bad(`já há um robô com estas regras ligado em ${symbol} · ${tf}`);
  if (n >= MAX_ROBOTS) return bad(`Você já tem ${MAX_ROBOTS} robôs: exclua algum.`);
  let candles;
  try { candles = (await ruleCandles(symbol, tf, market, env)).candles; } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 502 }); }
  const closed = closedCount(candles, tf, market), ref = candles[closed - 1];
  if (!ref) return bad('sem candles para este papel');
  // no diário da B3 o worker importa o histórico longo logo depois; nos outros, só há os candles que já vieram
  if (strategy && !(market === 'b3' && tf === '1d') && closed < warmup(strategy.def)) return bad(`${symbol} tem só ${closed} candles em ${tf}: esta estratégia precisa de ${warmup(strategy.def)} para dar o primeiro sinal`);
  if (market === 'b3' && b.capital < candles.at(-1)!.close) return bad('o valor não compra nem uma ação deste papel');
  await pool.query(
    `INSERT INTO robots(user_id,market,env,symbol,timeframe,indicator,strategy_id,strategy_name,strategy_def,capital,stop_pct,gain_pct,step,state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [uid, market, env, symbol, tf, strategy ? null : b.indicator, strategy ? b.strategyId : null, strategy?.name ?? null, rules,
      b.capital, stopPct, gainPct, market === 'b3' ? 1 : 0.00001, JSON.stringify(initialState(b.capital, ref.time))]);
  return NextResponse.json({ ok: true });
});

/** Parar um robô (vende a posição simulada pelo último preço). */
export const PATCH = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const r = Number.isInteger(b.id) ? await getRobot(uid, b.id) : null;
  if (!r || r.status !== 'running') return bad('robô não encontrado');
  await pool.query(`UPDATE robots SET status='stopped', stopped_at=now(), state=$3 WHERE id=$1 AND user_id=$2`,
    [r.id, uid, JSON.stringify(stopRobot(r.state, Math.floor(Date.now() / 1000), r.strategy ? TEST_COST_PCT : undefined))]);
  return NextResponse.json({ ok: true });
});

export const DELETE = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return bad('robô inválido');
  await pool.query('DELETE FROM robots WHERE id=$1 AND user_id=$2', [id, uid]);
  return NextResponse.json({ ok: true });
});
