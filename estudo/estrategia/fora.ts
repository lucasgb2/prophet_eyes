/**
 * Compressão e estouro nos Estados Unidos (compressao-fora.md, escrito antes de baixar os dados).
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/fora.ts <pasta> [quantas por dia]
 * Pasta: base.csv (fora_dados.py) e juros.csv (AAAA-MM-DD, % no dia). A regra e o teste são os do app; muda só a lista do dia (500 no lugar de 50).
 */
import { buildUniverse, paperTrades, sameDayRuler, testStrategy, UNIVERSE, type UniverseRow } from '../../web/src/lib/strategy-test';
import { cdiRates, csv, f, interval, iso, mean } from './contas';
import { TWELVE } from './doze';

const [dir, count = '500'] = process.argv.slice(2), { def } = TWELVE.find((s) => s.key === 'compressao')!;
const by = new Map<string, UniverseRow[]>();
for (const [symbol, ...x] of csv(`${dir}/base.csv`)) {
  const [time, open, high, low, close, volume, financial, dismes] = x.map(Number);
  (by.get(symbol) ?? by.set(symbol, []).get(symbol)!).push({ symbol, time, open, high, low, close, volume, financial, dismes, event: null });
}
const papers = buildUniverse(by, UNIVERSE.minCandles, Number(count));
by.clear();
const r = testStrategy(papers, def, 'universe', { timeframe: '1d', cdi: cdiRates(dir) }), ruler = sameDayRuler(papers);
const ops = papers.flatMap((p) => paperTrades(p.candles, def, p.eligible, null).trades.map((t) => ({ t: t.entryTime, r: t.retPct, v: t.retPct - ruler(t) })));
console.log(`${papers.length} papéis, ${count} por dia, compras de ${iso(Math.min(...ops.map((o) => o.t)))} a ${iso(Math.max(...ops.map((o) => o.t)))}`);
console.log(`${r.n} operações | acerto ${Math.round(r.winRate! * 100)}% | média ${f(r.meanPct!)}% | juros ${f(r.cdi?.meanPct ?? NaN)}% | fator ${r.profitFactor?.toFixed(3)} | abertas ${r.openAtEnd}`);
console.log(`vantagem ${f(r.ruler.edgePct!, 3)} (${f(r.ruler.ciLow!)} a ${f(r.ruler.ciHigh!)}) | placebo ${Math.round(r.placebo.beats! * 100)}% (média ${f(r.placebo.meanPct!)}) | metades ${f(r.halves.firstEdgePct!)} e ${f(r.halves.secondEdgePct!)}, sem ${r.halves.bestYear}: ${f(r.halves.withoutBestYearEdgePct!)}`);
console.log(`critérios: ${r.criteria.map((c) => `${c.id} ${c.ok ? 'sim' : 'não'}`).join(', ')} -> ${r.verdict}`);
for (const [a, b] of [['2001', '2007'], ['2008', '2013'], ['2014', '2019'], ['2020', '2026']]) {
  const x = ops.filter((o) => iso(o.t).slice(0, 4) >= a && iso(o.t).slice(0, 4) <= b), i = interval(x);
  console.log(`${a}–${b}: ${x.length} operações | média ${f(mean(x.map((o) => o.r)))}% | vantagem ${f(mean(x.map((o) => o.v)))} (${f(i.low)} a ${f(i.high)})`);
}
