/**
 * Revisão do teste de estratégias: as conferências de revisao.md, escritas antes de medir.
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/revisao.ts <conferência> <pasta dos dados> [opções]
 * Pasta: diario3.csv (dados.ts, com a marca de evento), bova.csv (epoch, abertura, máxima, mínima, fechamento, volume), cdi.csv (AAAA-MM-DD, taxa do dia em %),
 * fora.csv (papéis que passaram pela recuperação judicial), cinco.csv (candles de 5 minutos).
 */
import { readFileSync } from 'node:fs';
import type { ExitPlan, Trade } from '../../web/src/lib/backtest';
import { above, atLeast } from '../../web/src/lib/indicators';
import { brDayNo, strategyPlan } from '../../web/src/lib/strategy';
import { bootstrapMean, buildUniverse, isStock, paperTrades, rng, sameDayRuler, TEST_COST_PCT, testStrategy, type Paper, type UniverseRow } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';
import { TWELVE } from './doze';

const [what, dir, ...opts] = process.argv.slice(2);

const lines = (f: string) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map((l) => l.split(','));
export function readRows(f = 'diario3.csv'): Map<string, UniverseRow[]> {
  const by = new Map<string, UniverseRow[]>();
  for (const [symbol, ...x] of lines(f)) {
    if (!isStock(symbol)) continue;
    const [time, open, high, low, close, volume, financial, dismes] = x.map(Number), event = x[8] === 'B' || x[8] === 'C' ? x[8] : null;
    (by.get(symbol) ?? by.set(symbol, []).get(symbol)!).push({ symbol, time, open, high, low, close, volume, financial, dismes, event });
  }
  return by;
}
const bova: Candle[] = lines('bova.csv').map((x) => x.map(Number)).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f = (x: number, d = 2) => (Number.isFinite(x) ? `${x > 0 ? '+' : ''}${x.toFixed(d)}` : '—');
const iso = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);
const monthNo = (t: number) => { const d = new Date((t - 3 * 3600) * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const row = (...a: (string | number)[]) => console.log(a.map((x, i) => (i ? String(x).padStart(9) : String(x).padEnd(24))).join(' '));
/** Intervalo da média reamostrando blocos de `size` meses. `level`: 95 ou 99,6. */
function interval(ops: { t: number; v: number }[], size = 1, level = 0.95, seed = 20261229, draws = 5000) {
  const g = new Map<number, number[]>();
  for (const o of ops) { const k = Math.floor(monthNo(o.t) / size); (g.get(k) ?? g.set(k, []).get(k)!).push(o.v); }
  const sums = [...g.values()].map((x) => x.reduce((a, b) => a + b, 0)), n = [...g.values()].map((x) => x.length), rand = rng(seed), out: number[] = [];
  for (let d = 0; d < draws; d++) { let s = 0, c = 0; for (let k = 0; k < sums.length; k++) { const j = Math.floor(rand() * sums.length); s += sums[j]; c += n[j]; } out.push(s / c); }
  out.sort((a, b) => a - b);
  const q = (1 - level) / 2;
  return { low: out[Math.floor(q * draws)], high: out[Math.min(draws - 1, Math.floor((1 - q) * draws))] };
}

type Op = { p: Paper; t: Trade; edge: number; base: number };
/** As operações das doze, com a régua do app. */
function all(papers: Paper[]): { s: (typeof TWELVE)[number]; ops: Op[] }[] {
  const ruler = sameDayRuler(papers);
  return TWELVE.map((s) => ({ s, ops: papers.flatMap((p) => paperTrades(p.candles, s.def, p.eligible, bova).trades.map((t) => { const base = ruler(t); return { p, t, base, edge: t.retPct - base }; })) }));
}
const atOpen = (t: Trade) => t.reason === 'tempo' || t.reason === 'sinal contrário';

/** Execução mais dura que a do app. Com tudo em zero, tem de dar as mesmas operações. */
type Exec = { /** Encostar no alvo já basta (o app até a versão 2). */ touch?: boolean; /** Quanto o preço precisa passar do alvo. */ through?: number; /** Quanto o stop sai pior. */ slip?: number; /** No mesmo dia, o alvo vem antes do stop. */ targetFirst?: boolean };
function run(c: Candle[], plan: ExitPlan & { signal: boolean[] }, eligible: boolean[], x: Exec = {}) {
  const out: { entry: number; exit: number; ret: number; reason: string; both: boolean; stop: number | null; target: number | null }[] = [], skipped: { i: number; why: 'stop' | 'alvo' | 'sem stop' }[] = [];
  let pos: { i: number; price: number; stop: number | null; target: number | null } | null = null, order: 'buy' | 'sell' | 'time' | null = null;
  const close = (i: number, price: number, reason: string, both = false) => { out.push({ entry: pos!.i, exit: i, ret: (price / pos!.price - 1) * 100 - TEST_COST_PCT, reason, both, stop: pos!.stop, target: pos!.target }); pos = null; };
  for (let i = 0; i < c.length; i++) {
    const k = c[i];
    if (order === 'sell' || order === 'time') close(i, k.open, order === 'sell' ? 'sinal contrário' : 'tempo');
    else if (order === 'buy') {
      const lv = plan.levels(i - 1, k.open), target = lv ? lv.target ?? plan.targetAt(i) : null;
      if (!lv) skipped.push({ i, why: 'sem stop' });
      else if (lv.stop !== null && atLeast(lv.stop, k.open)) skipped.push({ i, why: 'stop' });
      else if (target !== null && atLeast(k.open, target)) skipped.push({ i, why: 'alvo' });
      else pos = { i, price: k.open, ...lv };
    }
    order = null;
    if (pos) {
      const p: { stop: number | null; target: number | null } = pos, target = p.target ?? plan.targetAt(i);
      const hitStop = p.stop !== null && atLeast(p.stop, k.low), hitTarget = target !== null && (x.touch ? atLeast(k.high, target) : above(k.high, target * (1 + (x.through ?? 0)))), both = hitStop && hitTarget;
      if (hitStop && !(both && x.targetFirst && k.open > p.stop!)) close(i, Math.min(k.open, p.stop!) * (1 - (x.slip ?? 0)), 'stop', both);
      else if (hitTarget) close(i, Math.max(k.open, target!), 'alvo', both);
    }
    if (pos) { if (plan.sell[i]) order = 'sell'; else if (plan.maxBars !== null && i - (pos as { i: number }).i + 1 >= plan.maxBars) order = 'time'; }
    else if (plan.signal[i] && eligible[i] && i < c.length - 1) order = 'buy';
  }
  if (pos) close(c.length - 1, c[c.length - 1].close, 'em aberto');
  return { ops: out, skipped };
}

const rates = () => lines('cdi.csv').map(([d, v]): [string, number] => [d, Number(v)]);
// ---------------------------------------------------------------------------------------------------- as doze, com o teste inteiro do app
if (what === 'doze') {
  const papers = buildUniverse(readRows()), cdi = rates(), br = (x: number | null, d = 2) => f(x ?? NaN, d).replace('.', ',');
  console.log(`${new Set(papers.map((p) => p.symbol)).size} papéis | operações | acerto | média | CDI | vantagem (IC 95%) | placebo | BOVA11 | fator | metades | sem o melhor ano | critérios | veredito`);
  for (const s of TWELVE.filter((x) => !opts.length || opts.includes(x.key))) {
    const r = testStrategy(papers, s.def, 'universe', { timeframe: '1d', market: 'b3', bova, cdi });
    console.log([s.key, r.n, `${Math.round(r.winRate! * 100)}%`, `${br(r.meanPct)}%`, `${br(r.cdi?.meanPct ?? null)}%`, `${br(r.ruler.edgePct)} (${br(r.ruler.ciLow)} a ${br(r.ruler.ciHigh)})`, `${Math.round(r.placebo.beats! * 100)}%`, br(r.bova?.edgePct ?? null), r.profitFactor?.toFixed(3).replace('.', ','),
      `${br(r.halves.firstEdgePct)} e ${br(r.halves.secondEdgePct)}`, `${br(r.halves.withoutBestYearEdgePct)} (${r.halves.bestYear})`, `${r.criteria.filter((c) => c.ok).length} de 5 (${r.criteria.filter((c) => c.ok).map((c) => c.id).join(', ')})`, r.verdict].join(' | '));
  }
}

// ---------------------------------------------------------------------------------------------------- 1. futuro
if (what === 'futuro') {
  const raw = readRows(), full = all(buildUniverse(raw)), end = Math.max(...[...raw.values()].map((r) => r.at(-1)!.time));
  const days = [...new Set([...raw.values()].flatMap((r) => r.map((x) => x.time)))].sort((a, b) => a - b), rand = rng(+(opts[0] ?? 1));
  const cuts = Array.from({ length: +(opts[1] ?? 4) }, () => days[300 + Math.floor(rand() * (days.length - 320))]);
  let checked = 0, wrong = 0;
  for (const cut of cuts) {
    const part = all(buildUniverse(new Map([...raw].map(([s, r]) => [s, r.filter((x) => x.time <= cut)]))));
    for (const [k, { s, ops }] of part.entries()) {
      const key = (o: Op) => `${o.p.symbol}|${o.t.entryTime}`, closed = (o: Op) => !o.t.open && o.t.exitTime <= cut;
      const a = new Map(ops.filter(closed).map((o) => [key(o), o])), b = new Map(full[k].ops.filter(closed).map((o) => [key(o), o]));
      const same = (x: Op, y?: Op) => !!y && x.t.exitTime === y.t.exitTime && x.t.reason === y.t.reason && Math.abs(x.t.retPct - y.t.retPct) < 1e-6 && Math.abs(x.edge - y.edge) < 1e-6;
      const bad = [...[...a].filter(([q, o]) => !same(o, b.get(q))), ...[...b].filter(([q]) => !a.has(q))];
      checked += b.size; wrong += bad.length;
      for (const [q, o] of bad.slice(0, 3)) console.log('  DIFERENTE', s.key, q, iso(+q.split('|')[1]), f(o.t.retPct, 4), 'na outra', f(b.get(q)?.t.retPct ?? a.get(q)?.t.retPct ?? NaN, 4));
    }
    console.log(`corte em ${iso(cut)}: ${part.reduce((n, x) => n + x.ops.length, 0)} operações até ali`);
  }
  console.log(`${checked} operações encerradas comparadas, ${wrong} diferentes (base até ${iso(end)})`);
}

// ---------------------------------------------------------------------------------------------------- 3, 11, 14 e 15. execução
if (what === 'execucao') {
  const papers = buildUniverse(readRows()), ruler = sameDayRuler(papers);
  console.log('média líquida por operação (%) com cada execução; "igual": as operações sem mudança são as do app');
  row('', 'ops', 'app', 'encosta', 'passa 0,05', 'stop -0,1', 'os dois', '| no mesmo dia', 'alvo 1º', 'empata em', '| puladas', 'stop', 'alvo', 'igual');
  for (const s of TWELVE) {
    const plans = papers.map((p) => ({ p, plan: strategyPlan(p.candles, s.def, bova) })), go = (x: Exec) => plans.flatMap(({ p, plan }) => run(p.candles, plan, p.eligible, x).ops);
    const app = papers.flatMap((p) => paperTrades(p.candles, s.def, p.eligible, bova).trades), base = go({}), m = (x: { ret: number }[]) => mean(x.map((o) => o.ret));
    const same = app.length === base.length && app.every((t, i) => Math.abs(t.retPct - base[i].ret) < 1e-9);
    const both = base.filter((o) => o.both).length, skipped = plans.flatMap(({ p, plan }) => run(p.candles, plan, p.eligible).skipped);
    row(s.key, base.length, f(m(base), 3), f(m(go({ touch: true })), 3), f(m(go({ through: 0.0005 })), 3), f(m(go({ slip: 0.001 })), 3), f(m(go({ through: 0.0005, slip: 0.001 })), 3), `${both} (${((both / base.length) * 100).toFixed(1)}%)`, f(m(go({ targetFirst: true })), 3), f(m(base) + TEST_COST_PCT), skipped.length, skipped.filter((x) => x.why === 'stop').length, skipped.filter((x) => x.why === 'alvo').length, same ? 'sim' : 'NÃO');
  }
  void ruler;
}

// ---------------------------------------------------------------------------------------------------- 4. papéis que somem
if (what === 'somem') {
  const raw = readRows(), papers = buildUniverse(raw), end = Math.max(...papers.map((p) => p.candles.at(-1)!.time)), later = new Map<string, { time: number; open: number; kind: string }[]>();
  for (const [symbol, time, open, , , , kind] of lines('fora.csv')) (later.get(symbol) ?? later.set(symbol, []).get(symbol)!).push({ time: +time, open: +open, kind });
  const gone = papers.filter((p) => end - p.candles.at(-1)!.time > 15 * 86400);
  console.log(`${gone.length} papéis ou trechos que terminam antes do fim da base`);
  for (const { s, ops } of all(papers)) {
    const cut = ops.filter((o) => o.t.open && end - o.t.exitTime > 15 * 86400);
    const real = cut.map((o) => { const last = raw.get(o.p.symbol)!.find((r) => r.time === o.t.exitTime)!, next = later.get(o.p.symbol)?.find((x) => x.time > o.t.exitTime); return { o, next, extra: next ? (next.open / last.close - 1) * 100 : null }; });
    const before = mean(ops.map((o) => o.t.retPct)), moved = real.filter((x) => x.extra != null && Math.abs(x.extra) > 0);
    const after = (ops.reduce((a, o) => a + o.t.retPct, 0) + moved.reduce((a, x) => a + (1 + (x.o.t.retPct + TEST_COST_PCT) / 100) * x.extra!, 0)) / ops.length;
    console.log(`${s.key.padEnd(22)} ${String(ops.length).padStart(5)} operações, ${String(cut.length).padStart(3)} cortadas (${moved.length} com preço depois): média ${f(before, 3)} -> ${f(after, 3)}  ${moved.map((x) => `${x.o.p.symbol} ${iso(x.o.t.exitTime)} ${f(x.extra!, 0)}% em ${iso(x.next!.time)}`).join('; ').slice(0, 230)}`);
  }
}

// ---------------------------------------------------------------------------------------------------- 5, 7, 10 e 13
if (what === 'partes') {
  const papers = buildUniverse(readRows()), list = all(papers);
  const acc = new Map<string, number>(), order: string[] = []; { let g = 1; for (const [d, v] of rates()) { acc.set(d, g); order.push(d); g *= 1 + v / 100; } }
  const cdiAt = (t: number) => { const d = iso(t); let v = acc.get(d); if (v === undefined) { let a = 0, b = order.length; while (a < b) { const m = (a + b) >> 1; if (order[m] < d) a = m + 1; else b = m; } v = acc.get(order[Math.min(a, order.length - 1)])!; } return v; };

  // retorno médio de todas as elegíveis, de cada dia, para cada duração
  const days = [...new Set(papers.flatMap((p) => p.candles.map((c) => brDayNo(c.time))))].sort((a, b) => a - b), at = new Map(days.map((d, i) => [d, i]));
  const spans = new Set<string>(); for (const { ops } of list) for (const { t } of ops) spans.add(`${at.get(brDayNo(t.exitTime))! - at.get(brDayNo(t.entryTime))!}|${atOpen(t)}`);
  const grid = papers.map((p) => { const o = new Float64Array(days.length).fill(NaN), c = new Float64Array(days.length).fill(NaN), ok = new Uint8Array(days.length); p.candles.forEach((x, i) => { const k = at.get(brDayNo(x.time))!; o[k] = x.open; c[k] = x.close; if (i && p.eligible[i - 1]) ok[k] = 1; }); const last = at.get(brDayNo(p.candles.at(-1)!.time))!; let v = NaN; for (let k = 0; k < days.length; k++) { if (Number.isFinite(c[k])) v = c[k]; else c[k] = v; } return { o, c, ok, last }; });
  const anyDay = new Map<string, number>();
  for (const key of spans) {
    const [span, open] = [+key.split('|')[0], key.endsWith('true')]; let sum = 0, n = 0;
    for (let d = 0; d + span < days.length; d++) { let s = 0, m = 0; for (const g of grid) if (g.ok[d]) { const z = d + span, px = open && Number.isFinite(g.o[z]) ? g.o[z] : g.c[z]; s += px / g.o[d] - 1; m++; } if (m) { sum += s / m; n++; } }
    anyDay.set(key, (sum / n) * 100);
  }
  // variação da noite de todas as elegíveis, por dia da compra
  const night = new Map<number, [number, number]>();
  for (const p of papers) p.candles.forEach((c, i) => { if (i && p.eligible[i - 1]) { const k = brDayNo(c.time), v = night.get(k) ?? night.set(k, [0, 0]).get(k)!; v[0] += c.open / p.candles[i - 1].close - 1; v[1]++; } });

  console.log('INTERVALO: meia largura do intervalo de 95% da vantagem (p.p.) com blocos de 1, 3, 6 e 12 meses');
  const ratios: number[][] = [[], [], []];
  for (const { s, ops } of list) {
    const e = ops.map((o) => ({ t: o.t.entryTime, v: o.edge })), w = [1, 3, 6, 12].map((k) => { const c = interval(e, k); return { ...c, half: (c.high - c.low) / 2 }; });
    w.slice(1).forEach((x, i) => ratios[i].push(x.half / w[0].half));
    row(s.key, ops.length, f(mean(ops.map((o) => o.edge))), ...w.map((x) => x.half.toFixed(3)), `| ${f(w[1].low)} a ${f(w[1].high)}`);
  }
  console.log(`mais largo, na média das doze: 3 meses ${f((mean(ratios[0]) - 1) * 100, 1)}%, 6 meses ${f((mean(ratios[1]) - 1) * 100, 1)}%, 12 meses ${f((mean(ratios[2]) - 1) * 100, 1)}%`);

  console.log('\nCDI: média líquida por operação, o CDI dos mesmos dias e a diferença');
  for (const { s, ops } of list) { const c = ops.map((o) => (cdiAt(o.t.exitTime) / cdiAt(o.t.entryTime) - 1) * 100), r = mean(ops.map((o) => o.t.retPct)); row(s.key, f(r), f(mean(c)), f(r - mean(c)), r > 0 && r < mean(c) ? 'troca de sinal' : '', `| ${mean(ops.map((o) => o.t.bars)).toFixed(1)} pregões`); }

  console.log('\nPARTES do resultado bruto por operação: qualquer dia + momento + escolha do papel (intervalos de 99,6%, blocos de 3 meses)');
  row('', 'bruto', 'qualquer', 'momento', '', 'escolha', '');
  for (const { s, ops } of list) {
    const part = ops.map((o) => { const u = anyDay.get(`${at.get(brDayNo(o.t.exitTime))! - at.get(brDayNo(o.t.entryTime))!}|${atOpen(o.t)}`)!; return { t: o.t.entryTime, u, m: o.base + TEST_COST_PCT - u, e: o.edge, r: o.t.retPct + TEST_COST_PCT }; });
    const cm = interval(part.map((x) => ({ t: x.t, v: x.m })), 3, 0.996), ce = interval(part.map((x) => ({ t: x.t, v: x.e })), 3, 0.996);
    row(s.key, f(mean(part.map((x) => x.r))), f(mean(part.map((x) => x.u))), f(mean(part.map((x) => x.m))), `${f(cm.low)} a ${f(cm.high)}`, f(mean(part.map((x) => x.e))), `${f(ce.low)} a ${f(ce.high)}`, cm.low > 0 ? '<- momento' : '', ce.low > 0 ? '<- escolha' : '');
  }

  console.log('\nNOITE entre o sinal e a compra (%): do papel, dos outros da lista e a diferença (intervalo de 99,6%, por mês)');
  for (const { s, ops } of list) {
    const n = ops.map((o) => { const i = o.t.entryIdx, v = night.get(brDayNo(o.t.entryTime))!; return { t: o.t.entryTime, own: (o.p.candles[i].open / o.p.candles[i - 1].close - 1) * 100, all: (v[0] / v[1]) * 100 }; });
    const co = interval(n.map((x) => ({ t: x.t, v: x.own })), 1, 0.996), cd = interval(n.map((x) => ({ t: x.t, v: x.own - x.all })), 1, 0.996);
    row(s.key, f(mean(n.map((x) => x.own)), 3), `${f(co.low)} a ${f(co.high)}`, f(mean(n.map((x) => x.all)), 3), f(mean(n.map((x) => x.own - x.all)), 3), `${f(cd.low)} a ${f(cd.high)}`, co.low > 0 ? '<- noite' : '', cd.low > 0 ? '<- mais que os outros' : '');
  }
  void bootstrapMean;
}
