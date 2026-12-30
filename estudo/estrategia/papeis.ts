/**
 * Resultado de cada estratégia papel a papel, e se ele é mais do que sorte. Critérios em papeis.md, escritos antes de rodar.
 *
 * Uso: npx tsx ../estudo/estrategia/papeis.ts scan.csv bova.json
 */
import { paperTrades, rng, sameDayRuler, bootstrapMean } from '../../web/src/lib/strategy-test';
import { EXAMPLE_NAME, EXAMPLE_STRATEGY, type Strategy } from '../../web/src/lib/strategy';
import { CATALOG } from '../../web/src/lib/strategy-catalog';
import { readBova, readUniverse } from './dados';

const [csv, json] = process.argv.slice(2);
const papers = readUniverse(csv), bova = readBova(json), ruler = sameDayRuler(papers);
const MIN_OPS = 10, EDGE = 0.3, DRAWS = 2000, TOP = 10, MIN_HALF = 5, MIN_PAPERS = 20;

const ABOVE_21: Strategy = { steps: [{ conds: [{ t: 'above_ma', ma: 'ema', n: 21 }] }], window: 10, exit: { stopPct: 4, targetPct: 8, maxBars: null } };
const LIST = [...CATALOG.map(({ name, def }) => ({ name, def })), { name: EXAMPLE_NAME, def: EXAMPLE_STRATEGY }, { name: 'Estratégia 2', def: ABOVE_21 }];

type Op = { symbol: string; t: number; ret: number; edge: number };
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const f = (x: number, d = 2) => `${x > 0 ? '+' : ''}${x.toFixed(d)}`;
const bySymbol = (ops: Op[]) => { const g = new Map<string, Op[]>(); for (const o of ops) (g.get(o.symbol) ?? g.set(o.symbol, []).get(o.symbol)!).push(o); return g; };
const good = (g: Op[]) => mean(g.map((o) => o.ret)) > 0 && mean(g.map((o) => o.edge)) >= EDGE;
const month = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 7);
const corr = (a: number[], b: number[]) => { const x = mean(a), y = mean(b); return a.reduce((s, v, i) => s + (v - x) * (b[i] - y), 0) / Math.sqrt(a.reduce((s, v) => s + (v - x) ** 2, 0) * b.reduce((s, v) => s + (v - y) ** 2, 0)); };

const all = LIST.map(({ name, def }) => {
  const ops = papers.flatMap((p) => paperTrades(p.candles, def, p.eligible, bova).trades.map((t): Op => ({ symbol: p.symbol, t: t.entryTime, ret: t.retPct, edge: t.retPct - ruler(t) }))).sort((a, b) => a.t - b.t);
  return { name, ops };
});
console.log('Conferência com o app (operações, média, vantagem):');
for (const { name, ops } of all) console.log(`  ${name}: ${ops.length}, ${f(mean(ops.map((o) => o.ret)), 4)}%, ${f(mean(ops.map((o) => o.edge)), 4)} p.p.`);

// ---------------------------------------------------------------- prova 1: mais pares bons do que a sorte dá?
const rand = rng(20261230), totals = new Array<number>(DRAWS).fill(0);
const pairs: { name: string; symbol: string; n: number; win: number; ret: number; edge: number }[] = [];
let real = 0, eligible = 0;
console.log(`\nProva 1, pares com ${MIN_OPS}+ operações: quantos foram bem, e quantos iriam por sorte`);
for (const { name, ops } of all) {
  const groups = [...bySymbol(ops)].filter(([, g]) => g.length >= MIN_OPS);
  if (!groups.length) { console.log(`  ${name}: nenhum papel com ${MIN_OPS} operações`); continue; }
  for (const [symbol, g] of groups) pairs.push({ name, symbol, n: g.length, win: g.filter((o) => o.ret > 0).length / g.length, ret: mean(g.map((o) => o.ret)), edge: mean(g.map((o) => o.edge)) });
  const hit = groups.filter(([, g]) => good(g)).length, sizes = groups.map(([, g]) => g.length), pool = [...ops], draws: number[] = [];
  for (let d = 0; d < DRAWS; d++) {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let at = 0, n = 0;
    for (const size of sizes) { let r = 0, e = 0; for (let k = at; k < at + size; k++) { r += pool[k].ret; e += pool[k].edge; } at += size; if (r > 0 && e / size >= EDGE) n++; }
    draws.push(n); totals[d] += n;
  }
  real += hit; eligible += groups.length;
  console.log(`  ${name}: ${hit} de ${groups.length} papéis; por sorte, ${mean(draws).toFixed(1)}; maior que ${((draws.filter((x) => x < hit).length / DRAWS) * 100).toFixed(0)}% dos sorteios`);
}
const sorted = [...totals].sort((a, b) => a - b);
console.log(`  TOTAL: ${real} de ${eligible}; por sorte, ${mean(totals).toFixed(1)} (95% dos sorteios até ${sorted[Math.floor(0.95 * DRAWS)]}); maior que ${((totals.filter((x) => x < real).length / DRAWS) * 100).toFixed(1)}% dos sorteios`);

// ---------------------------------------------------------------- prova 2: quem foi bem continua bem?
console.log(`\nProva 2, os ${TOP} melhores papéis da 1ª metade, medidos na 2ª:`);
const chosen: Op[] = [], rest: Op[] = [], before: Op[] = [], xs: number[] = [], ys: number[] = [];
for (const { name, ops } of all) {
  const half = ops.length >> 1, first = bySymbol(ops.slice(0, half)), second = ops.slice(half);
  const ranked = [...first].filter(([, g]) => g.length >= MIN_HALF).map(([symbol, g]) => ({ symbol, edge: mean(g.map((o) => o.edge)), g })).sort((a, b) => b.edge - a.edge);
  if (ranked.length < MIN_PAPERS) { console.log(`  ${name}: só ${ranked.length} papéis com ${MIN_HALF}+ operações na 1ª metade, fica de fora`); continue; }
  const top = ranked.slice(0, TOP), names = new Set(top.map((x) => x.symbol)), then = second.filter((o) => names.has(o.symbol));
  const later = bySymbol(second), both = ranked.filter((x) => (later.get(x.symbol)?.length ?? 0) >= MIN_HALF), a = both.map((x) => x.edge), b = both.map((x) => mean(later.get(x.symbol)!.map((o) => o.edge)));
  xs.push(...a); ys.push(...b);
  chosen.push(...then); rest.push(...second); before.push(...top.flatMap((x) => x.g));
  console.log(`  ${name}: 1ª metade ${f(mean(top.flatMap((x) => x.g).map((o) => o.edge)))} p.p.; 2ª metade ${f(mean(then.map((o) => o.edge)))} p.p. e ${f(mean(then.map((o) => o.ret)))}% por operação (${then.length} op); todos na 2ª: ${f(mean(second.map((o) => o.edge)))} p.p. e ${f(mean(second.map((o) => o.ret)))}%; correlação ${corr(a, b).toFixed(2)} em ${both.length} papéis`);
}
const months = new Map<string, number[]>();
for (const o of chosen) (months.get(month(o.t)) ?? months.set(month(o.t), []).get(month(o.t))!).push(o.edge);
const ci = bootstrapMean([...months.values()], rng(20261230))!;
console.log(`  JUNTAS: escolhidos ${f(mean(before.map((o) => o.edge)))} p.p. na 1ª metade e ${f(mean(chosen.map((o) => o.edge)))} p.p. na 2ª (intervalo de 95%: ${f(ci.low)} a ${f(ci.high)}), ${f(mean(chosen.map((o) => o.ret)))}% por operação em ${chosen.length} operações; todos na 2ª: ${f(mean(rest.map((o) => o.edge)))} p.p. e ${f(mean(rest.map((o) => o.ret)))}%; correlação entre as metades ${corr(xs, ys).toFixed(2)} em ${xs.length} pares`);

// ---------------------------------------------------------------- os melhores e os piores, só para mostrar
const row = (p: (typeof pairs)[number]) => `  ${p.symbol} com ${p.name}: ${p.n} operações, acerto ${Math.round(p.win * 100)}%, ${f(p.ret)}% por operação, vantagem ${f(p.edge)} p.p.`;
pairs.sort((a, b) => b.edge - a.edge);
console.log(`\nMaiores vantagens:\n${pairs.slice(0, 12).map(row).join('\n')}\nMenores vantagens:\n${pairs.slice(-6).map(row).join('\n')}`);
