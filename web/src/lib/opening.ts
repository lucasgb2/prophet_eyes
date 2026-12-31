/** Estudo da abertura: entrar no primeiro candle do pregão e sair no fim do enésimo. Funções puras. */
import type { Candle } from './types';

export type Stat = {
  days: number; winRate: number;
  /** Médias por operação, em fração (0,01 = 1%). `gross` é sem custo. */
  mean: number; gross: number; median: number;
  /** Soma dos resultados líquidos (mesmo valor em cada dia, sem reinvestir). */
  total: number; worst: number; best: number;
  /** Intervalo de 95% da média líquida. */
  low: number; high: number;
  /** Média líquida na primeira e na segunda metade dos dias. */
  firstHalf: number; secondHalf: number;
};

export type OpeningResult = {
  from: string; to: string; days: number;
  /** Dias deixados de fora: o primeiro candle não é o das 10h, ou há menos candles que o pedido. */
  skipped: number;
  buy: Stat | null; sell: Stat | null;
  /** Entrar na direção do primeiro candle, na abertura do segundo. */
  follow: Stat | null;
  /** Quanto o preço anda, em módulo, na janela da abertura e nas outras janelas do mesmo tamanho. */
  openingMove: number; otherMove: number;
  /** De onde vieram os candles ('yfinance' ou 'profit') e, no Profit, o que a ponte já gravou. */
  source?: string;
  recorded?: { days: number; firstDay: string | null; excludedBad: number };
};

const brDay = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

export function stat(gross: number[], cost: number): Stat | null {
  if (gross.length < 2) return null;
  const net = gross.map((r) => r - cost), m = mean(net), n = net.length;
  const se = Math.sqrt(net.reduce((a, r) => a + (r - m) ** 2, 0) / (n - 1) / n);
  const sorted = [...net].sort((a, b) => a - b), mid = n >> 1;
  return {
    days: n, winRate: net.filter((r) => r > 0).length / n, mean: m, gross: mean(gross),
    median: n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    total: m * n, worst: sorted[0], best: sorted[n - 1], low: m - 1.96 * se, high: m + 1.96 * se,
    firstHalf: mean(net.slice(0, mid)), secondHalf: mean(net.slice(mid)),
  };
}

/** Os n primeiros candles do dia vêm em sequência, sem buraco (um buraco deslocaria a saída "no n-ésimo candle"). */
const inSequence = (d: Candle[], n: number, periodS: number) => d.slice(1, n).every((c, i) => c.time - d[i].time === periodS);

/**
 * `candles` em ordem crescente. O dia de hoje fica de fora, porque pode estar incompleto. Com `periodS` (duração do
 * candle em segundos), também ficam de fora os dias com buraco nos n primeiros candles.
 */
export function openingStudy(candles: Candle[], n: number, cost: number, nowS = Date.now() / 1000, periodS?: number): OpeningResult | null {
  const byDay = new Map<string, Candle[]>();
  for (const c of candles) (byDay.get(brDay(c.time)) ?? byDay.set(brDay(c.time), []).get(brDay(c.time))!).push(c);
  byDay.delete(brDay(nowS));
  const atTen = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(11, 16) === '10:00';
  const days = [...byDay].filter(([, d]) => d.length >= n && atTen(d[0].time) && (!periodS || inSequence(d, n, periodS)));
  if (!days.length) return null;
  const move: number[] = [], follow: number[] = [], opening: number[] = [], other: number[] = [];
  for (const [, d] of days) {
    const exit = d[n - 1].close;
    move.push(exit / d[0].open - 1);
    opening.push(Math.abs(exit / d[0].open - 1));
    for (let i = n; i + n <= d.length; i += n) other.push(Math.abs(d[i + n - 1].close / d[i].open - 1));
    const dir = Math.sign(d[0].close - d[0].open);
    if (n >= 2 && dir !== 0) follow.push(dir * (exit / d[1].open - 1));
  }
  return {
    from: days[0][0], to: days[days.length - 1][0], days: days.length, skipped: byDay.size - days.length,
    buy: stat(move, cost), sell: stat(move.map((r) => -r), cost), follow: stat(follow, cost),
    openingMove: mean(opening), otherMove: mean(other),
  };
}
