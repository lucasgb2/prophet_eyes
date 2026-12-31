/** Contas que os estudos repetem: média, datas, CSV, CDI e o intervalo por meses reamostrados. */
import { readFileSync } from 'node:fs';
import { rng } from '../../web/src/lib/strategy-test';

export const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
/** Número com sinal e vírgula. */
export const f = (x: number, d = 2) => (Number.isFinite(x) ? `${x > 0 ? '+' : ''}${x.toFixed(d)}`.replace('.', ',') : '—');
/** Dia do pregão (Brasília) de um candle do diário. */
export const iso = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);
export const monthNo = (t: number) => { const d = new Date((t - 3 * 3600) * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
export const csv = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => l.split(','));
export const row = (...a: (string | number)[]) => console.log(a.map((x, i) => (i ? String(x).padStart(9) : String(x).padEnd(22))).join(' '));

/** Taxas do CDI por dia: [AAAA-MM-DD, % no dia]. */
export const cdiRates = (dir: string) => csv(`${dir}/cdi.csv`).map(([d, v]): [string, number] => [d, Number(v)]);
/** Quanto 1 real aplicado no CDI desde o começo da série vale na manhã de cada dia. */
export function cdiValue(rates: [string, number][]): (day: string) => number {
  const days = rates.map(([d]) => d), value = [1];
  for (const [, v] of rates) value.push(value[value.length - 1] * (1 + v / 100));
  return (day) => { let a = 0, b = days.length; while (a < b) { const m = (a + b) >> 1; if (days[m] < day) a = m + 1; else b = m; } return value[a]; };
}

/** Intervalo da média reamostrando blocos de `size` meses (com 1 mês e 95%, é o do app). */
export function interval(ops: { t: number; v: number }[], level = 0.95, size = 1, seed = 20261229, draws = 5000) {
  const g = new Map<number, [number, number]>();
  for (const o of ops) { const k = Math.floor(monthNo(o.t) / size), x = g.get(k) ?? g.set(k, [0, 0]).get(k)!; x[0] += o.v; x[1]++; }
  const s = [...g.values()], rand = rng(seed), out: number[] = [], q = (1 - level) / 2;
  for (let d = 0; d < draws; d++) { let sum = 0, n = 0; for (let k = 0; k < s.length; k++) { const j = Math.floor(rand() * s.length); sum += s[j][0]; n += s[j][1]; } out.push(sum / n); }
  out.sort((a, b) => a - b);
  return { low: out[Math.floor(q * draws)], high: out[Math.min(draws - 1, Math.floor((1 - q) * draws))] };
}
