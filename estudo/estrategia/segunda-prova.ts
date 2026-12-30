/**
 * Segunda prova (critérios em segunda-prova.md): as estratégias pedidas nas ações líquidas da B3 em um período dos arquivos
 * oficiais. Usa o mesmo teste do app. Os CSV vêm de `ler-b3.py`, um por ano.
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/segunda-prova.ts pasta-dos-csv 2012-01-01 2021-10-31 mola recuo-ema21
 */
import { readFileSync } from 'node:fs';
import { EXAMPLE_NAME, EXAMPLE_STRATEGY } from '../../web/src/lib/strategy';
import { CATALOG } from '../../web/src/lib/strategy-catalog';
import { buildUniverse, isStock, testStrategy, type UniverseRow } from '../../web/src/lib/strategy-test';
import { explainVerdict } from '../../web/src/lib/strategy-text';
import type { Candle } from '../../web/src/lib/types';

const [dir, from, to, ...keys] = process.argv.slice(2);
const start = Date.parse(`${from}T03:00:00Z`) / 1000, end = Date.parse(`${to}T03:00:00Z`) / 1000;
const by = new Map<string, UniverseRow[]>(), bova: Candle[] = [];
for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) for (const line of readFileSync(`${dir}/${y}.csv`, 'utf8').split('\n')) {
  const [symbol, time, open, high, low, close, volume, financial, dismes, bdi, , kind] = line.split(','), t = +time;
  if (!kind || t < start || t > end || !(+open > 0 && +close > 0)) continue;
  const c = { time: t, open: +open, high: +high, low: +low, close: +close, volume: +volume };
  if (symbol === 'BOVA11') bova.push(c);
  if (bdi !== '02' || !isStock(symbol) || !/^(ON|PN|UNT)/.test(kind)) continue; // lote padrão, só ação e unit
  (by.get(symbol) ?? by.set(symbol, []).get(symbol)!).push({ symbol, ...c, financial: +financial, dismes: +dismes });
}
for (const list of [bova, ...by.values()]) list.sort((a, b) => a.time - b.time);
const papers = buildUniverse(by);

const day = (t: number | null) => (t == null ? '—' : new Date(t * 1000).toISOString().slice(0, 10));
const n2 = (x: number | null | undefined, d = 2) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d)}`);
for (const key of keys) {
  const s = key === 'recuo-ema21' ? { name: EXAMPLE_NAME, def: EXAMPLE_STRATEGY } : CATALOG.find((t) => t.key === key)!;
  const r = testStrategy(papers, s.def, 'universe', { timeframe: '1d', market: 'b3', bova });
  console.log(`\n### ${s.name}: ${r.verdict.toUpperCase()}\n${explainVerdict(r)}`);
  console.log(`dados ${day(r.from)} a ${day(r.to)}, ${r.papers} papéis; operações ${r.n}, a primeira saída em ${day(r.sums[0]?.t ?? null)}; ${r.openAtEnd} abertas no fim`);
  console.log(`acerto ${((r.winRate ?? 0) * 100).toFixed(1)}% | média ${n2(r.meanPct, 4)}% | mediana ${n2(r.medianPct)}% | ganho/perda ${n2(r.payoff)} | fator de lucro ${n2(r.profitFactor)} | duração ${n2(r.avgBars, 1)} | por papel e ano ${n2(r.perPaperYear)}`);
  console.log(`vantagem ${n2(r.ruler.edgePct, 4)} p.p. (${n2(r.ruler.ciLow, 3)} a ${n2(r.ruler.ciHigh, 3)}), régua ${n2(r.ruler.meanPct)}% | BOVA11 ${n2(r.bova?.edgePct, 3)} p.p. em ${r.bova?.trades} operações, segurar ${n2(r.bova?.holdPct, 0)}%`);
  console.log(r.criteria.map((c) => `${c.ok ? 'sim' : 'NÃO'}  ${c.label}: ${c.detail}`).join('\n'));
  console.log('ano a ano: ' + r.years.map((y) => `${y.year} ${y.n} op ${n2(y.meanPct)}% vant ${n2(y.edgePct)}`).join(' | '));
}
