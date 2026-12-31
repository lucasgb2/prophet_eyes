/**
 * Escolher a estratégia pelo jeito do papel (continua ou devolve os movimentos). Critérios em jeito.md e, para 2005 a 2011, em
 * jeito-segunda-prova.md, escritos antes de rodar.
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/jeito.ts diario.csv conferir|calibrar|rodar [primeiro ano, último ano, ano que divide]
 * `conferir` e `calibrar` não mostram nada do jeito verdadeiro.
 */
import { templateOf } from '../../web/src/lib/strategy-catalog';
import { bootstrapMean, meanStep, paperTrades, rng, sameDayRuler, shuffleCandles, type Paper } from '../../web/src/lib/strategy-test';
import { readUniverse } from './dados';

const [csv, mode, first = '2017', last = '2026', split = '2022'] = process.argv.slice(2);
const YEARS = Array.from({ length: +last - +first + 1 }, (_, i) => +first + i), BACK = 5, SPAN = 10, MIN = 750, SPLIT = +split, EDGE = 0.3, BOOT = 5000, DRAWS = 1000;
const papers = readUniverse(csv), ruler = sameDayRuler(papers);
const yearOf = (t: number) => new Date((t - 3 * 3600) * 1000).getUTCFullYear(), monthOf = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 7);
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f = (x: number, d = 2) => `${x > 0 ? '+' : ''}${x.toFixed(d)}`;

type Op = { p: number; year: number; month: string; ret: number; edge: number; t: Parameters<typeof ruler>[0] };
const opsOf = (key: string): Op[] => papers.flatMap((x, p) => paperTrades(x.candles, templateOf(key)!.def, x.eligible).trades
  .map((t) => ({ p, year: yearOf(t.entryTime), month: monthOf(t.entryTime), ret: t.retPct, edge: t.retPct - ruler(t), t })));
const trend = opsOf('tartarugas-20'), back = opsOf('ifr2');

// ---------------------------------------------------------------------------------------------------- jeito
const returns = papers.map((p) => p.candles.map((c, i) => (i ? Math.log(c.close / p.candles[i - 1].close) : 0)));
/** Onde começa cada ano em cada papel. */
const starts = papers.map((p) => { const ys = p.candles.map((c) => yearOf(c.time)); return (y: number) => { const i = ys.findIndex((v) => v >= y); return i < 0 ? ys.length : i; }; });
const windows = papers.map((_, p) => YEARS.map((y) => [starts[p](y - BACK), starts[p](y)]));
const lastDay = YEARS.map((y) => Math.max(...papers.map((p, i) => p.candles[starts[i](y) - 1]?.time ?? 0)));
const listed = papers.map((p) => YEARS.map((_, k) => p.eligible[p.candles.findIndex((c) => c.time === lastDay[k])] === true));

function varianceRatio(r: number[], from: number, to: number): number | null {
  if (to - from < MIN) return null;
  const a = Math.max(from, 1), n = to - a;
  let m = 0; for (let i = a; i < to; i++) m += r[i]; m /= n;
  let v1 = 0, vq = 0, sum = 0;
  for (let i = a; i < to; i++) {
    v1 += (r[i] - m) ** 2; sum += r[i] - (i - SPAN >= a ? r[i - SPAN] : 0);
    if (i - a >= SPAN - 1) vq += (sum - SPAN * m) ** 2;
  }
  return vq / (n - SPAN + 1) / (SPAN * (v1 / n));
}
/** Grupo de cada papel em cada ano: 1 continua, -1 devolve, 0 sem histórico. */
function groups(rets: number[][]): number[][] {
  const vr = papers.map((_, p) => windows[p].map(([a, b]) => varianceRatio(rets[p], a, b)));
  const cut = YEARS.map((_, k) => { const s = vr.flatMap((v, p) => (listed[p][k] && v[k] != null ? [v[k]!] : [])).sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; });
  return vr.map((v) => v.map((x, k) => (x == null ? 0 : x > cut[k] ? 1 : -1)));
}
const inYears = (y: number) => y >= YEARS[0] && y <= YEARS[YEARS.length - 1];
const groupOf = (g: number[][], o: Op) => (inYears(o.year) ? g[o.p][o.year - YEARS[0]] : 0);
const drawn = (seed: number) => { const rand = rng(seed); return groups(returns.map((r) => { const x = [...r]; for (let i = x.length - 1; i > 1; i--) { const j = 1 + Math.floor(rand() * i); [x[i], x[j]] = [x[j], x[i]]; } return x; })); };

// ---------------------------------------------------------------------------------------------------- ganho
/** Somas e contagens por mês: tendência em quem continua, em quem devolve; retorno em quem devolve, em quem continua. */
type Month = { s: number[]; n: number[] };
function table(g: number[][], edge = (o: Op) => o.edge): Map<string, Month> {
  const out = new Map<string, Month>();
  for (const [ops, base, side] of [[trend, 0, 1], [back, 2, -1]] as const) for (const o of ops) {
    const k = groupOf(g, o); if (!k) continue;
    const m = out.get(o.month) ?? out.set(o.month, { s: [0, 0, 0, 0], n: [0, 0, 0, 0] }).get(o.month)!, i = base + (k === side ? 0 : 1);
    m.s[i] += edge(o); m.n[i]++;
  }
  return out;
}
function gain(months: Month[]) {
  const s = [0, 0, 0, 0], n = [0, 0, 0, 0];
  for (const m of months) for (let i = 0; i < 4; i++) { s[i] += m.s[i]; n[i] += m.n[i]; }
  const e = s.map((x, i) => x / n[i]), t = e[0] - e[1], b = e[2] - e[3];
  return { g: (t + b) / 2, t, b, e, n };
}
function interval(months: Month[], boots: number, seed: number) {
  const rand = rng(seed), out: number[] = [];
  for (let k = 0; k < boots; k++) out.push(gain(months.map(() => months[Math.floor(rand() * months.length)])).g);
  out.sort((a, b) => a - b);
  return { low: out[Math.floor(0.025 * boots)], high: out[Math.floor(0.975 * boots)] };
}
const halves = (t: Map<string, Month>) => [true, false].map((first) => gain([...t].filter(([m]) => (+m.slice(0, 4) < SPLIT) === first).map(([, v]) => v)).g);

// ---------------------------------------------------------------------------------------------------- passos
if (mode === 'conferir') {
  for (const [name, ops] of [['Tartarugas 20', trend], ['IFR2', back]] as const) console.log(`${name}: ${ops.length} operações, ${f(mean(ops.map((o) => o.ret)))}%, vantagem ${f(mean(ops.map((o) => o.edge)))} p.p.; de ${first} a ${last}, ${ops.filter((o) => inYears(o.year)).length}`);
  // só quantos papéis têm jeito medido em cada ano, não qual
  const g = groups(returns);
  YEARS.forEach((y, k) => console.log(`${y}: último pregão antes ${new Date(lastDay[k] * 1000).toISOString().slice(0, 10)}, na lista ${listed.filter((l) => l[k]).length}, com jeito ${g.filter((x, p) => listed[p][k] && x[k]).length}, operações sem grupo ${[...trend, ...back].filter((o) => o.year === y && !groupOf(g, o)).length} de ${[...trend, ...back].filter((o) => o.year === y).length}`));
}
if (mode === 'calibrar') {
  const draws = Array.from({ length: DRAWS }, (_, d) => { const t = table(drawn(5000 + d)), months = [...t.values()], x = gain(months); return { ...x, ...interval(months, 400, 900 + d), h: halves(t) }; });
  const gs = draws.map((d) => d.g).sort((a, b) => a - b), q95 = gs[Math.floor(0.95 * DRAWS)];
  console.log(`G por sorte: média ${f(mean(gs), 3)}, 95% dos sorteios até ${f(q95, 3)}, 2,5% a 97,5%: ${f(gs[25], 3)} a ${f(gs[975], 3)}; meia largura média do intervalo ${mean(draws.map((d) => (d.high - d.low) / 2)).toFixed(3)}`);
  // ganho de mentira somado às operações da escolha certa: quantas vezes os critérios 1 a 5 aprovam
  for (const add of [0, 0.3, 0.5, 0.75, 1, 1.5]) console.log(`ganho verdadeiro de ${add.toFixed(2)}: aprovado em ${((draws.filter((d) => d.g + add >= EDGE && d.low + add > 0 && d.g + add > q95 && d.h.every((x) => x + add > 0) && d.t + add > 0 && d.b + add > 0).length / DRAWS) * 100).toFixed(1)}%`);
}
if (mode === 'rodar') {
  const g = groups(returns), t = table(g), months = [...t.values()], x = gain(months), ci = interval(months, BOOT, 20261231), h = halves(t);
  const nulls = Array.from({ length: DRAWS }, (_, d) => gain([...table(drawn(5000 + d)).values()]).g), above = nulls.filter((v) => v < x.g).length / DRAWS;
  const masked = (k: number): Paper[] => papers.map((p, i) => ({ ...p, eligible: p.eligible.map((e, j) => { const y = p.candles[j + 1] ? yearOf(p.candles[j + 1].time) : 0; return e && inYears(y) && g[i][y - YEARS[0]] === k; }) }));
  const own = new Map([1, -1].map((k) => [k, { papers: masked(k), ruler: sameDayRuler(masked(k)) }])), xo = gain([...table(g, (o) => o.ret - own.get(groupOf(g, o))!.ruler(o.t)).values()]);
  const names = ['Tartarugas em quem continua', 'Tartarugas em quem devolve', 'IFR2 em quem devolve', 'IFR2 em quem continua'];
  const cell = (i: number) => (i < 2 ? trend : back).filter((o) => groupOf(g, o) === [1, -1, -1, 1][i]);
  names.forEach((n, i) => { const c = cell(i); console.log(`${n}: ${c.length} operações, acerto ${((c.filter((o) => o.ret > 0).length / c.length) * 100).toFixed(0)}%, média ${f(mean(c.map((o) => o.ret)))}%, vantagem ${f(x.e[i], 3)} p.p. (régua do grupo ${f(xo.e[i], 3)})`); });
  const line = (ok: boolean, s: string) => console.log(`${ok ? 'sim' : 'NÃO'}  ${s}`);
  console.log(`\nA. G = ${f(x.g, 3)} p.p. (Tartarugas ${f(x.t, 3)}, IFR2 ${f(x.b, 3)})`);
  line(x.g >= EDGE, `1. G de 0,30 ou mais: ${f(x.g, 3)}`);
  line(ci.low > 0, `2. intervalo de 95%: ${f(ci.low, 3)} a ${f(ci.high, 3)}`);
  line(above >= 0.95, `3. maior que ${(above * 100).toFixed(1)}% dos sorteios`);
  line(h.every((v) => v > 0), `4. ${first}-${SPLIT - 1} ${f(h[0], 3)}; ${split}-${last} ${f(h[1], 3)}`);
  line(x.t > 0 && x.b > 0, `5. diferenças: ${f(x.t, 3)} e ${f(x.b, 3)}`);
  line(xo.g > 0, `6. com a régua do grupo: ${f(xo.g, 3)}`);

  const chosen = [...cell(0), ...cell(2)].sort((a, b) => a.t.entryTime - b.t.entryTime), edges = chosen.map((o) => o.edge), by = <K,>(key: (o: Op) => K) => { const m = new Map<K, number[]>(); for (const o of chosen) (m.get(key(o)) ?? m.set(key(o), []).get(key(o))!).push(o.edge); return m; };
  const cb = bootstrapMean([...by((o) => o.month).values()], rng(20261229))!, half = chosen.length >> 1, years = [...by((o) => o.year)].sort((a, b) => b[1].reduce((p, q) => p + q, 0) - a[1].reduce((p, q) => p + q, 0));
  const all = meanStep(papers), real = mean(chosen.map((o) => o.ret)), fake: number[] = [];
  for (let r = 0; r < 30; r++) {
    const rets: number[] = [];
    papers.forEach((p, i) => { const c = shuffleCandles(p.candles, rng(7919 * (r + 1) + i), all / meanStep([p])); for (const [k, key] of [[1, 'tartarugas-20'], [-1, 'ifr2']] as const) { const m = own.get(k)!.papers[i]; if (m.eligible.some(Boolean)) rets.push(...paperTrades(c, templateOf(key)!.def, m.eligible).trades.map((o) => o.retPct)); } });
    fake.push(mean(rets));
  }
  const beats = fake.filter((v) => v < real).length / fake.length, a = mean(edges.slice(0, half)), b = mean(edges.slice(half)), without = mean(years.slice(1).flatMap(([, v]) => v));
  console.log(`\nB. Escolha certa: ${chosen.length} operações`);
  line(real > 0, `média ${f(real, 3)}%`); line(mean(edges) >= EDGE, `vantagem ${f(mean(edges), 3)} p.p.`); line(cb.low > 0, `intervalo ${f(cb.low, 3)} a ${f(cb.high, 3)}`);
  line(beats >= 0.95, `placebo ${(beats * 100).toFixed(0)}% (média ${f(mean(fake), 3)}%)`); line(a > 0 && b > 0 && without > 0, `metades ${f(a, 3)} e ${f(b, 3)}; sem ${years[0][0]} ${f(without, 3)}`);
  const other = [...cell(1), ...cell(3)];
  console.log(`\nInformação: escolha trocada ${other.length} operações, média ${f(mean(other.map((o) => o.ret)), 3)}%, vantagem ${f(mean(other.map((o) => o.edge)), 3)}`);
  let same = 0, both = 0; g.forEach((v) => v.forEach((k, i) => { if (i && k && v[i - 1]) { both++; if (k === v[i - 1]) same++; } }));
  console.log(`mesmo grupo no ano seguinte: ${((same / both) * 100).toFixed(0)}% de ${both}`);
  for (const s of ['PETR4', 'VALE3']) console.log(s, papers.flatMap((p, i) => (p.symbol === s ? [YEARS.map((y, k) => `${y} ${['devolve', '—', 'continua'][g[i][k] + 1]}`).join(', ')] : [])).join(' | '));
  console.log('ano a ano, G: ' + YEARS.map((y) => { const v = gain([...t].filter(([m]) => +m.slice(0, 4) === y).map(([, w]) => w)); return `${y} ${f(v.g)}`; }).join(' | '));
}
