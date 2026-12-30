import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from './backtest';
import { bootstrapMean, buildUniverse, paperTrades, rng, shuffleCandles, simOpts, testStrategy, tradeFrom, type Paper, type UniverseRow } from './strategy-test';
import type { Strategy } from './strategy';
import type { Candle } from './types';

const DAY = 86400, T0 = Date.UTC(2020, 0, 2, 3) / 1000; // 02/01/2020 00:00 de Brasília

/**
 * Série de teste: passeio aleatório. Com `planted`, o candle que vem depois do primeiro candle de alta de uma sequência
 * (o candle em que a estratégia "bullish" compra) sobe `planted`% em média; fora isso não há vantagem nenhuma.
 */
function series(n: number, seed: number, planted = 0): Candle[] {
  const r = rng(seed); let prev = 50, lastUp = false, lastLastUp = false;
  return Array.from({ length: n }, (_, i) => {
    const open = prev, drift = lastUp && !lastLastUp ? planted / 100 : 0;
    const close = open * (1 + drift + (r() - 0.5) * 0.02);
    const c = { time: T0 + i * DAY, open, high: Math.max(open, close) * (1 + r() * 0.004), low: Math.min(open, close) * (1 - r() * 0.004), close, volume: 1000 + Math.floor(r() * 3000) };
    lastLastUp = lastUp; lastUp = close > open; prev = close; return c;
  });
}
const bullish: Strategy = { steps: [{ conds: [{ t: 'bullish' }] }], window: 3, exit: { stopPct: null, targetPct: null, maxBars: 1 } };
const stopTarget: Strategy = { steps: [{ conds: [{ t: 'bullish' }, { t: 'volume_above', n: 10, mult: 1.2 }] }], window: 3, exit: { stopPct: 2, targetPct: 3, maxBars: null } };
const paper = (c: Candle[], symbol = 'TESTE'): Paper => ({ symbol, candles: c, eligible: c.map(() => true) });

test('uma operação isolada (régua) dá a mesma conta da simulação', () => {
  for (const strat of [bullish, stopTarget, { ...stopTarget, exit: { stopPct: 3, targetPct: null, maxBars: 7 } }]) {
    const c = series(500, 5), o = simOpts(strat), res = paperTrades(c, strat);
    assert.ok(res.trades.length > 5, 'precisa de operações para o teste valer');
    for (const t of res.trades) assert.ok(Math.abs(t.retPct - tradeFrom(c, t.entryIdx, o)) < 1e-9, `entrada no candle ${t.entryIdx}`);
  }
});

test('preços embaralhados: mesmos blocos, candles válidos, outra ordem, mesma semente = mesmo resultado', () => {
  const c = series(300, 3), a = shuffleCandles(c, rng(1)), b = shuffleCandles(c, rng(1)), d = shuffleCandles(c, rng(2));
  assert.equal(a.length, c.length);
  assert.deepEqual(a, b); assert.notDeepEqual(a, d);
  assert.deepEqual(a[0], c[0]);
  assert.deepEqual(a.map((x) => x.time), c.map((x) => x.time));
  assert.deepEqual(a.slice(1).map((x) => x.volume).sort((x, y) => x - y), c.slice(1).map((x) => x.volume).sort((x, y) => x - y));
  for (const x of a) { assert.ok(x.high >= Math.max(x.open, x.close) - 1e-9 && x.low <= Math.min(x.open, x.close) + 1e-9); assert.ok(x.low > 0); }
  // o retorno total não muda (o produto das proporções é o mesmo)
  assert.ok(Math.abs(a.at(-1)!.close / a[0].close - c.at(-1)!.close / c[0].close) < 1e-9);
  assert.notDeepEqual(a.map((x) => x.close), c.map((x) => x.close));
});

test('intervalo por reamostragem de meses', () => {
  const same = bootstrapMean([[2, 2], [2], [2, 2, 2]], rng(1), 500)!;
  assert.deepEqual(same, [2, 2]);
  const noisy = bootstrapMean(Array.from({ length: 24 }, (_, i) => [i % 2 ? 1 : -1, i % 2 ? 1.2 : -0.8]), rng(1), 2000)!;
  assert.ok(noisy[0] < 0.1 && noisy[1] > 0.1 && noisy[0] < noisy[1]);
  assert.equal(bootstrapMean([[1]], rng(1)), null);
});

test('vantagem plantada: aprovada, e com todos os critérios à vista', () => {
  const c = series(1500, 21, 1.2), r = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '1d', symbol: 'TESTE' });
  assert.ok(r.n >= 30, `${r.n} operações`);
  assert.ok(r.meanPct! > 0.5, `média ${r.meanPct}`);
  assert.ok(r.ruler.edgePct! > 0.3);
  assert.ok(r.ruler.ciLow! > 0);
  assert.ok(r.placebo.beats! >= 0.95, `placebo ${r.placebo.beats}`);
  assert.equal(r.placebo.runs, 200);
  assert.deepEqual(r.criteria.map((x) => x.id), ['media', 'regua', 'intervalo', 'placebo', 'metades']);
  assert.ok(r.criteria.every((x) => x.ok), JSON.stringify(r.criteria.filter((x) => !x.ok)));
  assert.equal(r.verdict, 'aprovada');
  assert.equal(r.mode, 'symbol'); assert.equal(r.bova, null);
  assert.ok(r.series.length > 100 && r.series.length <= 301);
  assert.ok(r.trades.length <= 200 && r.trades.at(-1)!.entryTime >= r.trades[0].entryTime);
});

test('sem vantagem nenhuma: não é aprovada (custo come o resultado)', () => {
  const r = testStrategy([paper(series(1500, 33, 0))], bullish, 'symbol', { timeframe: '1d' });
  assert.ok(r.n >= 30);
  assert.notEqual(r.verdict, 'aprovada');
  assert.ok(r.meanPct! < 0.1);
});

test('poucas operações: inconclusiva, mesmo que o número pareça bom', () => {
  const r = testStrategy([paper(series(150, 21, 3))], { ...bullish, steps: [{ conds: [{ t: 'bullish' }, { t: 'volume_above', n: 5, mult: 3 }] }] }, 'symbol', { timeframe: '1d' });
  assert.ok(r.n < 30);
  assert.equal(r.verdict, 'inconclusiva');
  assert.equal(r.minTrades, 30);
});

test('BOVA11 nas mesmas datas: só no diário, com o critério e as contas', () => {
  const c = series(1500, 21, 1.2), bova = series(1500, 77, 0);
  const d = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '1d', bova });
  assert.ok(d.criteria.some((x) => x.id === 'bova'));
  assert.ok(d.bova && d.bova.trades > 100 && d.bova.edgePct != null && d.bova.holdPct != null);
  assert.ok(d.series.every((x) => x.b != null));
  const edge = d.bova!.edgePct!;
  // conferência à mão: a média de (operação - BOVA11) tem de bater com o que as operações mostram
  const bovaDay = new Map(bova.map((x) => [Math.floor((x.time - 3 * 3600) / DAY), x]));
  const diffs = d.trades.map((t) => { const a = bovaDay.get(Math.floor((t.entryTime - 3 * 3600) / DAY)), z = bovaDay.get(Math.floor((t.exitTime - 3 * 3600) / DAY)); return t.retPct - ((t.reason === 'tempo' ? z!.open : z!.close) / a!.open - 1 - 0.002) * 100; });
  assert.equal(d.trades.length, 200);
  assert.ok(Math.abs(diffs.reduce((x, y) => x + y, 0) / diffs.length - edge) < 1.5, 'mesma ordem de grandeza nas últimas 200');
  const intraday = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '15m', bova });
  assert.equal(intraday.bova, null); assert.ok(!intraday.criteria.some((x) => x.id === 'bova'));
});

test('universo: elegível só entre os maiores do dia, e papel curto fica de fora', () => {
  const rows = (symbol: string, n: number, fin: number): UniverseRow[] => series(n, symbol.length * 13 + fin).map((c) => ({ ...c, symbol, dismes: 100, financial: fin * (1 + (c.time % 7) / 100) }));
  const m = new Map<string, UniverseRow[]>([['GRANDE3', rows('GRANDE3', 300, 9e8)], ['MEDIA4', rows('MEDIA4', 300, 5e8)], ['CURTA3', rows('CURTA3', 100, 9e9)], ['PEQUENA3', rows('PEQUENA3', 300, 1e6)]]);
  const u = buildUniverse(m, 252, 2);
  assert.deepEqual(u.map((p) => p.symbol).sort(), ['GRANDE3', 'MEDIA4']);
  const g = u.find((p) => p.symbol === 'GRANDE3')!;
  assert.equal(g.eligible.slice(0, 251).filter(Boolean).length, 0, 'antes de 252 pregões ninguém é elegível');
  assert.ok(g.eligible.slice(251).every(Boolean));
  const only1 = buildUniverse(m, 252, 1);
  assert.deepEqual(only1.map((p) => p.symbol), ['GRANDE3']);
});

test('universo: junta as operações dos papéis e sorteia o placebo em vários papéis', () => {
  const papers = ['AAAA3', 'BBBB4', 'CCCC3', 'DDDD4'].map((s, k) => paper(series(1200, 100 + k, 1.2), s));
  const r = testStrategy(papers, bullish, 'universe', { timeframe: '1d' });
  assert.equal(r.mode, 'universe'); assert.equal(r.papers, 4); assert.equal(r.symbol, null);
  assert.ok(r.n >= 100 && r.minTrades === 100, `${r.n}`);
  assert.equal(r.placebo.runs, 30);
  assert.equal(r.verdict, 'aprovada');
  assert.deepEqual(r.series, []);
  assert.ok(new Set(r.trades.map((t) => t.symbol)).size > 1);
});

test('compra e saída seguem a simulação: sinal no fechamento, entrada na abertura seguinte', () => {
  const c = series(400, 9), res = paperTrades(c, bullish);
  assert.ok(res.trades.length > 10);
  for (const t of res.trades) {
    assert.equal(t.entryPrice, c[t.entryIdx].open, 'entra na abertura');
    assert.ok(c[t.entryIdx - 1].close > c[t.entryIdx - 1].open, 'o candle anterior à entrada deu o sinal');
    assert.ok(t.entryIdx === 0 || !(c[t.entryIdx - 2]?.close > c[t.entryIdx - 2]?.open) || t.entryIdx < 2, 'só o primeiro candle de alta de uma sequência dá sinal');
  }
  // sem a regra do "primeiro de uma fila", compraria em todo candle de alta: mais operações
  const all = simulate(c, c.map((x) => x.close > x.open), c.map(() => false), simOpts(bullish));
  assert.ok(all.trades.length > res.trades.length);
});
