/** Desempenho das operações reais encerradas. R = resultado dividido pelo que se aceitou perder na entrada. Funções puras. */
import { COST } from './suggest';

export const MIN_SAMPLE = 30;       // abaixo disso a tela avisa que é cedo para concluir
const BEYOND_PLAN_R = -1.15;        // perdeu bem mais do que o stop previa

export type Closed = {
  symbol: string; setup: string | null; qty: number;
  entryTime: number; entryPrice: number; exitTime: number; exitPrice: number;
  initialStop: number | null; stopLate: boolean; stopWidened: boolean;
};

/** Série diária em ordem de data (AAAA-MM-DD). CDI: taxa do dia em %. Ibovespa: fechamento. */
export type Series = [string, number][];

export const brDay = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);
export const moneyOf = (t: Closed) => t.qty * (t.exitPrice - t.entryPrice) - t.qty * t.entryPrice * COST;

/** Perda aceita na entrada, com o custo (mesma conta da calculadora). null = sem stop abaixo da compra. */
export const riskOf = (t: Closed) =>
  t.initialStop == null || t.initialStop >= t.entryPrice ? null : t.qty * (t.entryPrice - t.initialStop + t.entryPrice * COST);

export const rOf = (t: Closed) => { const risk = riskOf(t); return risk == null ? null : moneyOf(t) / risk; };

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : null);

/** Maior queda do acumulado, partindo de zero. */
export function drawdown(results: number[]): number {
  let total = 0, peak = 0, worst = 0;
  for (const r of results) { total += r; peak = Math.max(peak, total); worst = Math.max(worst, peak - total); }
  return worst;
}

export type Stats = {
  n: number; wins: number; money: number; maxDrawdown: number;
  /** Só as operações com stop inicial abaixo da compra. */
  nR: number; avgR: number | null; sumR: number; avgWinR: number | null; avgLossR: number | null; maxDrawdownR: number;
  avgRisk: number | null; maxRisk: number | null;
  withoutStop: number; lateStop: number; widened: number; beyondPlan: number;
};

export function stats(trades: Closed[]): Stats {
  const list = [...trades].sort((a, b) => a.exitTime - b.exitTime);
  const money = list.map(moneyOf);
  const r = list.map(rOf).filter((x): x is number => x != null);
  const risk = list.map(riskOf).filter((x): x is number => x != null);
  return {
    n: list.length, wins: money.filter((m) => m > 0).length, money: sum(money), maxDrawdown: drawdown(money),
    nR: r.length, avgR: mean(r), sumR: sum(r), avgWinR: mean(r.filter((x) => x > 0)), avgLossR: mean(r.filter((x) => x <= 0)), maxDrawdownR: drawdown(r),
    avgRisk: mean(risk), maxRisk: risk.length ? Math.max(...risk) : null,
    withoutStop: list.filter((t) => t.initialStop == null).length,
    lateStop: list.filter((t) => t.stopLate).length,
    widened: list.filter((t) => t.stopWidened).length,
    beyondPlan: r.filter((x) => x < BEYOND_PLAN_R).length,
  };
}

/** CDI acumulado do dia da compra até a véspera da venda (fração). null = a série não cobre o período. */
export function cdiBetween(cdi: Series, from: string, to: string): number | null {
  if (!cdi.length || from < cdi[0][0]) return null;
  // a série sai com um dia de atraso: tolera alguns dias sem publicação no fim
  if (Date.parse(to) - Date.parse(cdi[cdi.length - 1][0]) > 5 * 86400_000) return null;
  return cdi.reduce((f, [d, rate]) => (d >= from && d < to ? f * (1 + rate / 100) : f), 1) - 1;
}

/** Variação entre os fechamentos dos dois dias (ou os últimos antes deles). */
export function indexBetween(closes: Series, from: string, to: string): number | null {
  const at = (day: string) => {
    let hit: [string, number] | undefined;
    for (const c of closes) { if (c[0] > day) break; hit = c; }
    return hit && Date.parse(day) - Date.parse(hit[0]) <= 7 * 86400_000 ? hit[1] : null;
  };
  const a = at(from), b = at(to);
  return a == null || b == null ? null : b / a - 1;
}

export type Comparison = { n: number; yours: number; cdi: number; ibov: number };

/** O mesmo dinheiro, nos mesmos dias, no CDI e no Ibovespa. Só entram operações com as duas séries. */
export function compare(trades: Closed[], cdi: Series, ibov: Series): Comparison {
  const out = { n: 0, yours: 0, cdi: 0, ibov: 0 };
  for (const t of trades) {
    const from = brDay(t.entryTime), to = brDay(t.exitTime);
    const c = cdiBetween(cdi, from, to), i = indexBetween(ibov, from, to);
    if (c == null || i == null) continue;
    const invested = t.qty * t.entryPrice;
    out.n++; out.yours += moneyOf(t); out.cdi += invested * c; out.ibov += invested * i;
  }
  return out;
}

export function groupBySetup(trades: Closed[]): { setup: string; stats: Stats }[] {
  const groups = new Map<string, Closed[]>();
  for (const t of trades) { const k = t.setup ?? 'sem tipo'; (groups.get(k) ?? groups.set(k, []).get(k)!).push(t); }
  return [...groups].map(([setup, list]) => ({ setup, stats: stats(list) })).sort((a, b) => b.stats.n - a.stats.n);
}
