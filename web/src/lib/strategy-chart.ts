/** Operações de um teste prontas para desenhar sobre os candles: passos, compra, venda, stop e alvo. Funções puras. */
import { ema, sma, type Series } from './indicators';
import { previous, type Strategy } from './strategy';
import { paperTrades, type Paper } from './strategy-test';
import type { Candle } from './types';

export type ChartOp = {
  /** Candle em que cada passo se cumpriu; o último é o do sinal. */
  steps: number[];
  entryTime: number; entryPrice: number; exitTime: number; exitPrice: number;
  /** Fixados na entrada, em preço. O alvo que anda a cada candle fica null. */
  stop: number | null; target: number | null;
  retPct: number; bars: number; reason: string;
};
/** `level`: nível de preço (máxima ou mínima anterior), que muda em degraus; senão, média. */
export type ChartLine = { name: string; level: boolean; points: { time: number; value: number }[] };
export type StrategyChart = { candles: Candle[]; ops: ChartOp[]; lines: ChartLine[] };

type Guide = { name: string; level: boolean; values: (c: Candle[]) => Series };
const MAX_LINES = 4;

/** O que a regra olha no preço: médias, máximas e mínimas anteriores citadas nas condições e no alvo, sem repetir. */
export function guides(s: Strategy): Guide[] {
  const out = new Map<string, Guide>();
  const average = (ma: 'ema' | 'sma', n: number) => { const name = ma === 'ema' ? `EMA ${n}` : `Média ${n}`; out.set(name, { name, level: false, values: (c) => (ma === 'ema' ? ema : sma)(c.map((x) => x.close), n) }); };
  const level = (side: 'high' | 'low', n: number) => { const name = `${side === 'high' ? 'Máxima' : 'Mínima'} ${n === 1 ? 'do candle anterior' : `dos ${n} anteriores`}`; out.set(name, { name, level: true, values: (c) => previous(c, n, side) }); };
  for (const c of [...s.steps.flatMap((x) => x.conds), ...(s.exit.when ?? [])]) {
    if ('ma' in c) { average(c.ma, c.n); if ('slow' in c) average(c.ma, c.slow); }
    else if (c.t === 'break_high') level('high', c.n);
    else if (c.t === 'break_low' || c.t === 'false_break') level('low', c.n);
  }
  if (s.exit.target?.t === 'high') level('high', s.exit.target.n);
  return [...out.values()].slice(0, MAX_LINES);
}

/** `papers`: os trechos de um mesmo papel (um só, a não ser que ele tenha sumido do pregão por semanas), em ordem. */
export function strategyChart(papers: Paper[], s: Strategy, market: Candle[] | null = null): StrategyChart {
  const candles: Candle[] = [], ops: ChartOp[] = [], list = guides(s);
  const lines: ChartLine[] = list.map(({ name, level }) => ({ name, level, points: [] }));
  for (const p of papers) {
    const c = p.candles, { trades, steps } = paperTrades(c, s, p.eligible, market);
    candles.push(...c);
    list.forEach((g, k) => g.values(c).forEach((v, i) => { if (v != null) lines[k].points.push({ time: c[i].time, value: v }); }));
    for (const t of trades) ops.push({
      steps: (steps[t.entryIdx - 1] ?? []).map((i) => c[i].time),
      entryTime: t.entryTime, entryPrice: t.entryPrice, exitTime: t.exitTime, exitPrice: t.exitPrice,
      stop: t.stop, target: t.target, retPct: t.retPct, bars: t.bars, reason: t.reason,
    });
  }
  return { candles, ops, lines };
}
