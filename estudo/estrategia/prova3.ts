/**
 * Terceira prova: as doze em 2001–2012, e a compra no leilão de fechamento (terceira-prova.md, escrito antes de rodar).
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/prova3.ts <lista | junta | doze | fechamento> <pasta> [novo | tudo | visto] [chaves]
 * `doze` com STOP=fechamento: as mesmas regras vendendo no fechamento do dia que tocou no stop (stop-no-fechamento.md).
 * Pasta: base.csv (dados.ts, de 2000 a 2026), mercado.csv (Ibovespa até 28/12/2012 na escala do BOVA11, e BOVA11 depois), cdi.csv e, para `junta`, diario3.csv (de 2012 em diante).
 */
import { atLeast } from '../../web/src/lib/indicators';
import { brDayNo, strategyPlan, type Strategy } from '../../web/src/lib/strategy';
import { paperTrades, rng, sameDayRuler, TEST_COST_PCT, testStrategy, type Paper } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';
import { cdiRates, f, interval, iso, mean, monthNo, row } from './contas';
import { readBova, readUniverse } from './dados';
import { TWELVE } from './doze';

const [what, dir, span = 'novo', ...keys] = process.argv.slice(2);
/** Compras de cada trecho; no `novo`, os candles vão mais seis meses, para as posições abertas terminarem. */
const SPANS: Record<string, [from: string, to: string, end: string]> = { novo: ['2001-01-02', '2012-12-28', '2013-06-28'], tudo: ['2001-01-02', '2026-12-31', '2026-12-31'], visto: ['2013-01-02', '2026-12-31', '2026-12-31'] };
const late = (def: Strategy): Strategy => (process.env.STOP === 'fechamento' ? { ...def, exit: { ...def.exit, stopAt: 'close' } } : def);
const list = TWELVE.filter((s) => !keys.length || keys.includes(s.key)).map((s) => ({ ...s, def: late(s.def) })), market = readBova(`${dir}/mercado.csv`);

/** Só as compras de `from` a `to` (o sinal é da véspera), com os candles até `end`. */
function cut(papers: Paper[], [from, to, end]: [string, string, string]): Paper[] {
  return papers.flatMap((p) => {
    const candles = p.candles.filter((c) => iso(c.time) <= end), eligible = candles.map((_, i) => p.eligible[i] && i + 1 < candles.length && iso(candles[i + 1].time) >= from && iso(candles[i + 1].time) <= to);
    return eligible.some(Boolean) ? [{ ...p, candles, eligible }] : [];
  });
}

if (what === 'lista') {
  const papers = readUniverse(`${dir}/base.csv`), n = new Map<number, number>();
  for (const p of papers) p.candles.forEach((c, i) => n.set(c.time, (n.get(c.time) ?? 0) + (p.eligible[i] ? 1 : 0)));
  const days = [...n].sort((a, b) => a[0] - b[0]), full = days.filter(([, k]) => k === 50), first = full[0][0];
  console.log(`${papers.length} trechos de ${new Set(papers.map((p) => p.symbol)).size} papéis; ${days.length} pregões, de ${iso(days[0][0])} a ${iso(days.at(-1)![0])}; 50 na lista desde ${iso(first)}; depois disso, dias com menos de 50: ${days.filter(([t, k]) => t > first && k !== 50).length}`);
  const missing = days.filter(([t]) => !market.some((m) => brDayNo(m.time) === brDayNo(t))).map(([t]) => iso(t));
  console.log(`pregões sem o índice: ${missing.length} (${missing.slice(0, 8).join(', ')})`);
}

if (what === 'junta') {
  const joined = readUniverse(`${dir}/base.csv`), alone = readUniverse(`${dir}/diario3.csv`), after = Date.UTC(2013, 0, 2, 3) / 1000;
  const of = (papers: Paper[]) => { const ruler = sameDayRuler(papers); return (s: Strategy) => new Map(papers.flatMap((p) => paperTrades(p.candles, s, p.eligible, market).trades.filter((t) => t.entryTime >= after).map((t) => [`${p.symbol}|${t.entryTime}`, { r: t.retPct, e: t.retPct - ruler(t), x: t.exitTime }] as const))); };
  const a = of(joined), b = of(alone);
  row('', 'junta', 'só o app', 'iguais', 'média', 'média app', 'vantagem', 'do app');
  for (const s of list) { const x = a(s.def), y = b(s.def), same = [...x].filter(([k, v]) => { const w = y.get(k); return w && w.x === v.x && Math.abs(w.r - v.r) < 1e-6; }).length; row(s.key, x.size, y.size, same, f(mean([...x.values()].map((v) => v.r)), 3), f(mean([...y.values()].map((v) => v.r)), 3), f(mean([...x.values()].map((v) => v.e)), 3), f(mean([...y.values()].map((v) => v.e)), 3)); }
}

if (what === 'doze') {
  const papers = cut(readUniverse(`${dir}/base.csv`), SPANS[span]), cdi = cdiRates(dir), ruler = sameDayRuler(papers);
  for (const s of list) {
    const r = testStrategy(papers, s.def, 'universe', { timeframe: '1d', market: 'b3', bova: market, cdi });
    const edges = papers.flatMap((p) => paperTrades(p.candles, s.def, p.eligible, market).trades.map((t) => ({ t: t.entryTime, v: t.retPct - ruler(t) }))), wide = interval(edges, 0.996);
    console.log([s.key, r.n, `${Math.round(r.winRate! * 100)}%`, `${f(r.meanPct!)}%`, `${f((r.cdi?.meanPct ?? NaN))}%`, `${f(r.ruler.edgePct!)} (${f(r.ruler.ciLow!)} a ${f(r.ruler.ciHigh!)})`, `99,6%: ${f(wide.low)} a ${f(wide.high)}`, `${Math.round(r.placebo.beats! * 100)}%`, f(r.bova?.edgePct ?? NaN), r.profitFactor?.toFixed(3).replace('.', ','),
      `${f(r.halves.firstEdgePct!)} e ${f(r.halves.secondEdgePct!)}`, `${f(r.halves.withoutBestYearEdgePct!)} (${r.halves.bestYear})`, `${r.criteria.filter((c) => c.ok).length} de 5 (${r.criteria.filter((c) => c.ok).map((c) => c.id).join(', ')})`, `abertas ${r.openAtEnd}`].join(' | '));
  }
}

/**
 * A mesma simulação do app, com a compra no fechamento do candle do sinal. Stop, alvo e prazo contam do pregão seguinte, como se a compra fosse na abertura dele.
 * Sem abertura no meio, só não compra quem já está no stop ou no alvo.
 */
function atClose(c: Candle[], s: Strategy, eligible: boolean[]) {
  const plan = strategyPlan(c, s, market), out: { t: number; ret: number }[] = [];
  let pos: { i: number; price: number; stop: number | null; target: number | null } | null = null, order = false;
  const sell = (price: number) => { out.push({ t: c[pos!.i].time, ret: (price / pos!.price - 1) * 100 - TEST_COST_PCT }); pos = null; order = false; };
  for (let i = 0; i < c.length; i++) {
    if (pos && order) sell(c[i].open);
    if (pos) {
      const p: { stop: number | null; target: number | null } = pos, target = p.target ?? plan.targetAt(i);
      if (p.stop !== null && atLeast(p.stop, c[i].low)) sell(Math.min(c[i].open, p.stop));
      else if (target !== null && !atLeast(target, c[i].high)) sell(Math.max(c[i].open, target));
    }
    if (pos) order = plan.sell[i] || (plan.maxBars !== null && i - (pos as { i: number }).i + 1 >= plan.maxBars);
    else if (plan.signal[i] && eligible[i] && i < c.length - 1) {
      const lv = plan.levels(i, c[i].close), target = lv && (lv.target ?? plan.targetAt(i + 1));
      if (lv && !(lv.stop !== null && atLeast(lv.stop, c[i].close)) && !(target !== null && atLeast(c[i].close, target))) pos = { i: i + 1, price: c[i].close, ...lv };
    }
  }
  if (pos) sell(c[c.length - 1].close);
  return out;
}

if (what === 'fechamento') {
  const papers = cut(readUniverse(`${dir}/base.csv`), SPANS[span]);
  // soma e contagem de cada mês, por estratégia, nas duas compras
  const months = new Map<number, Float64Array>(), at = (t: number) => { const k = monthNo(t); return months.get(k) ?? months.set(k, new Float64Array(list.length * 4)).get(k)!; };
  row('', 'abertura', 'média', 'fechamento', 'média', 'melhora');
  const gain = list.map((s, k) => {
    const open = papers.flatMap((p) => paperTrades(p.candles, s.def, p.eligible, market).trades.map((t) => ({ t: t.entryTime, ret: t.retPct }))), close = papers.flatMap((p) => atClose(p.candles, s.def, p.eligible));
    for (const x of open) { const m = at(x.t); m[k * 4] += x.ret; m[k * 4 + 1]++; }
    for (const x of close) { const m = at(x.t); m[k * 4 + 2] += x.ret; m[k * 4 + 3]++; }
    const a = mean(open.map((x) => x.ret)), b = mean(close.map((x) => x.ret));
    row(s.key, open.length, f(a, 3), close.length, f(b, 3), f(b - a, 3));
    return b - a;
  });
  const m = [...months.values()], rand = rng(20261229), out: number[] = [];
  for (let d = 0; d < 5000; d++) {
    const sum = new Float64Array(list.length * 4);
    for (let k = 0; k < m.length; k++) { const x = m[Math.floor(rand() * m.length)]; for (let j = 0; j < sum.length; j++) sum[j] += x[j]; }
    out.push(mean(list.map((_, k) => sum[k * 4 + 2] / sum[k * 4 + 3] - sum[k * 4] / sum[k * 4 + 1])));
  }
  out.sort((a, b) => a - b);
  console.log(`melhora média das ${list.length}: ${f(mean(gain), 3)} p.p. (99%: ${f(out[25], 3)} a ${f(out[4974], 3)}); positiva em ${gain.filter((x) => x > 0).length} de ${list.length}`);
}
