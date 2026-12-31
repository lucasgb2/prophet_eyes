/** Operações de um robô prontas para desenhar: cada ponta no candle em que aconteceu. Funções puras. */
import type { Robot } from './robot';

export type Operation = {
  entry: { time: number; price: number };
  /** Na operação em aberto, o último candle e o último preço conhecido. */
  exit: { time: number; price: number };
  pct: number | null; open: boolean;
};

/** Último candle que começou até o instante dado (a venda ao parar o robô é carimbada com a hora do clique). */
function candleAt(times: number[], t: number): number | null {
  let lo = 0, hi = times.length - 1, hit: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) { hit = times[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return hit;
}

/** `times`: candles em ordem crescente. Operação que começa antes do primeiro deles fica de fora. */
export function operations(robot: Pick<Robot, 'state'>, times: number[]): Operation[] {
  const { trades, position, lastPrice } = robot.state;
  const out: Operation[] = [];
  for (const t of trades) {
    const a = candleAt(times, t.entryTime), b = candleAt(times, t.exitTime);
    if (a != null && b != null) out.push({ entry: { time: a, price: t.entryPrice }, exit: { time: b, price: t.exitPrice }, pct: t.pct, open: false });
  }
  const a = position && candleAt(times, position.entryTime);
  if (position && a != null) {
    const price = lastPrice ?? position.entryPrice;
    out.push({ entry: { time: a, price: position.entryPrice }, exit: { time: times[times.length - 1], price }, pct: (price / position.entryPrice - 1) * 100, open: true });
  }
  return out;
}
