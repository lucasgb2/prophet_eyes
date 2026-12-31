import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_OPTS, simulate, type Trade } from './backtest';
import { bootstrapMean, buildUniverse, cutPaper, expectedTrades, isStock, paperData, paperTrades, rng, sameDayRuler, shuffleCandles, spanRuler, TEST_VERSION, testStrategy, testStrategyInTurns, type Paper, type UniverseRow } from './strategy-test';
import { strategyPlan, usesVolume, type Exit, type Strategy } from './strategy';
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

const k = (i: number, open: number, high: number, low: number, close: number): Candle => ({ time: T0 + i * DAY, open, high, low, close, volume: 100 });
const exits = (steps: Strategy['steps'], e: Partial<Exit>, window = 5): Strategy => ({ steps, window, exit: { stopPct: null, targetPct: null, maxBars: null, ...e } });
const UP: Strategy['steps'] = [{ conds: [{ t: 'bullish' }] }];
const short = (c: Candle[], s: Strategy) => paperTrades(c, s).trades.map((t) => [t.entryIdx, t.exitIdx, t.entryPrice, Number(t.exitPrice.toFixed(6)), t.reason]);

test('saídas novas, conferidas à mão', () => {
  const up = k(0, 10, 11, 9, 10.5); // candle do sinal: mínima 9, máxima 11
  // stop na mínima do sinal (9) e alvo de 2x o risco: entrada 10, risco 1, alvo 12
  const setup = exits(UP, { stop: { t: 'setup' }, target: { t: 'r', k: 2 } });
  assert.deepEqual(short([up, k(1, 10, 11.9, 9.5, 9.8), k(2, 9.8, 12.5, 9.7, 9.7)], setup), [[1, 2, 10, 12, 'alvo']]);
  assert.deepEqual(short([up, k(1, 10, 10.1, 8.9, 9.8), k(2, 9.8, 9.9, 9.7, 9.7)], setup), [[1, 1, 10, 9, 'stop']]);
  assert.deepEqual(short([up, k(1, 10, 10.1, 9.5, 9.8), k(2, 8.5, 8.8, 8.4, 8.4)], setup), [[1, 2, 10, 8.5, 'stop']], 'abriu abaixo do stop: vende na abertura');
  // stop no fechamento: vende no fechamento do candle que tocou, para melhor ou para pior, também na abertura abaixo do stop; o alvo do mesmo dia não conta
  const late = exits(UP, { stop: { t: 'setup' }, target: { t: 'r', k: 2 }, stopAt: 'close' });
  assert.deepEqual(short([up, k(1, 10, 10.1, 8.9, 9.8), k(2, 9.8, 9.9, 9.7, 9.7)], late), [[1, 1, 10, 9.8, 'stop']]);
  assert.deepEqual(short([up, k(1, 10, 12.5, 7, 7.2), k(2, 7.2, 7.3, 7, 7)], late), [[1, 1, 10, 7.2, 'stop']]);
  assert.deepEqual(short([up, k(1, 10, 10.1, 9.5, 9.8), k(2, 8.5, 8.8, 8.4, 8.45)], late), [[1, 2, 10, 8.45, 'stop']]);
  assert.deepEqual(short([up, k(1, 10, 11.9, 9.5, 9.8), k(2, 9.8, 12.5, 9.7, 9.7)], late), [[1, 2, 10, 12, 'alvo']], 'sem tocar no stop, nada muda');
  // abertura já no stop: não compra, e um novo sinal depois compra
  assert.deepEqual(short([up, k(1, 8.9, 8.95, 8.5, 8.6), k(2, 8.6, 9, 8.5, 8.9), k(3, 8.8, 8.9, 8.7, 8.7)], setup), [[3, 3, 8.8, 8.7, 'em aberto']]);
  // alvo na máxima dos 2 anteriores: anda. No candle 3 ela é 10,3 e o preço passa por ela
  const high = exits(UP, { target: { t: 'high', n: 2 }, maxBars: 7 });
  assert.deepEqual(short([k(-1, 11, 11.5, 10.8, 10.9), up, k(1, 10, 10.3, 9.8, 9.9), k(2, 9.9, 10.2, 9.7, 9.8), k(3, 9.8, 10.6, 9.7, 9.7)], high), [[2, 4, 10, 10.3, 'alvo']]);
  assert.deepEqual(short([k(-1, 11, 11.5, 10.8, 10.9), up, k(1, 11.6, 11.7, 11, 11.1), k(2, 11.1, 11.2, 11, 11)], high), [], 'abriu acima do alvo: não compra');
  // prazo e venda por condição juntos: vale o que vier primeiro, sempre na abertura seguinte
  const both = exits(UP, { maxBars: 3, when: [{ t: 'break_low', n: 1 }] });
  assert.deepEqual(short([up, k(1, 10, 10.4, 9.8, 9.9), k(2, 9.9, 10.3, 9.7, 9.85), k(3, 9.8, 10.2, 9.75, 9.8), k(4, 9.7, 9.8, 9.6, 9.6)], both), [[1, 4, 10, 9.7, 'tempo']]);
  assert.deepEqual(short([up, k(1, 10, 10.4, 9.8, 9.9), k(2, 9.9, 10, 9.4, 9.5), k(3, 9.45, 9.6, 9.3, 9.4), k(4, 9.4, 9.5, 9.3, 9.35)], both), [[1, 3, 10, 9.45, 'sinal contrário']]);
});

test('o custo sai de cada operação, e stop e alvo em % seguem iguais à simulação antiga', () => {
  const c = series(500, 5), plan = strategyPlan(c, stopTarget);
  const old = simulate(c, plan.signal, c.map(() => false), { ...DEFAULT_OPTS, stopPct: 2, targetPct: 3, costPct: 0.2 });
  assert.ok(old.n > 5);
  assert.deepEqual(paperTrades(c, stopTarget).trades, old.trades);
  const bars = { ...stopTarget, exit: { stopPct: 3, targetPct: null, maxBars: 7 } };
  assert.deepEqual(paperTrades(c, bars).trades, simulate(c, plan.signal, c.map(() => false), { ...DEFAULT_OPTS, exit: 'bars', bars: 7, stopPct: 3, costPct: 0.2 }).trades);
});

const trade = (c: Candle[], entryIdx: number, exitIdx: number, reason: Trade['reason']): Trade =>
  ({ entryIdx, exitIdx, entryTime: c[entryIdx].time, exitTime: c[exitIdx].time, entryPrice: c[entryIdx].open, exitPrice: 0, retPct: 0, bars: 0, stop: null, target: null, reason, open: false });

test('régua do universo: a média das ações elegíveis no dia da entrada, vendidas no dia da saída', () => {
  const a = [k(0, 10, 10, 10, 10), k(1, 10, 10, 10, 10), k(2, 11, 11, 11, 12), k(3, 13, 13, 13, 13)];
  const b = [k(0, 50, 50, 50, 50), k(1, 50, 50, 50, 50), k(2, 40, 40, 40, 45)]; // parou de negociar no dia 2
  const out = [k(0, 1, 1, 1, 1), k(1, 1, 1, 1, 1), k(2, 9, 9, 9, 9), k(3, 9, 9, 9, 9)]; // não elegível
  const papers: Paper[] = [paper(a, 'AAAA3'), paper(b, 'BBBB3'), { ...paper(out, 'CCCC3'), eligible: [false, true, true, true] }];
  const ruler = sameDayRuler(papers), near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ${y}`);
  near(ruler(trade(a, 1, 2, 'tempo')), ((11 / 10 - 1 + 40 / 50 - 1) / 2) * 100 - 0.2);  // aberturas do dia 2
  near(ruler(trade(a, 1, 2, 'stop')), ((12 / 10 - 1 + 45 / 50 - 1) / 2) * 100 - 0.2);   // fechamentos do dia 2
  near(ruler(trade(a, 1, 3, 'tempo')), ((13 / 10 - 1 + 45 / 50 - 1) / 2) * 100 - 0.2);  // B não negociou no 3: último fechamento
  near(ruler(trade(a, 2, 3, 'stop')), ((13 / 11 - 1 + 45 / 40 - 1 + 0) / 3) * 100 - 0.2); // no dia 2 a C já entra (era elegível no 1)
});

test('régua do papel: qualquer candle, pelo mesmo número de candles', () => {
  const c = [k(0, 10, 10, 10, 10), k(1, 10, 10, 10, 11), k(2, 12, 12, 12, 12), k(3, 15, 15, 15, 18), k(4, 30, 30, 30, 30)];
  const ruler = spanRuler(paper(c), 1), near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ${y}`);
  near(ruler(trade(c, 1, 2, 'tempo')), ((12 / 10 + 15 / 12 + 30 / 15) / 3 - 1) * 100 - 0.2);
  near(ruler(trade(c, 1, 2, 'alvo')), ((12 / 10 + 18 / 12 + 30 / 15) / 3 - 1) * 100 - 0.2);
  near(ruler(trade(c, 1, 1, 'stop')), ((11 / 10 + 12 / 12 + 18 / 15 + 30 / 30) / 4 - 1) * 100 - 0.2);
  near(spanRuler(paper(c), 3)(trade(c, 3, 4, 'tempo')), (30 / 15 - 1) * 100 - 0.2);
});

test('preços embaralhados: mesmos blocos, candles válidos, outra ordem, mesma semente = mesmo resultado', () => {
  const c = series(300, 3), a = shuffleCandles(c, rng(1)), b = shuffleCandles(c, rng(1)), d = shuffleCandles(c, rng(2));
  assert.equal(a.length, c.length);
  assert.deepEqual(a, b); assert.notDeepEqual(a, d);
  assert.deepEqual(a[0], c[0]);
  assert.deepEqual(a.map((x) => x.time), c.map((x) => x.time));
  assert.deepEqual(a.slice(1).map((x) => x.volume).sort((x, y) => x - y), c.slice(1).map((x) => x.volume).sort((x, y) => x - y));
  for (const x of a) { assert.ok(x.high >= Math.max(x.open, x.close) - 1e-9 && x.low <= Math.min(x.open, x.close) + 1e-9); assert.ok(x.low > 0); }
  // o retorno total não muda (o produto das proporções é o mesmo), a não ser com outra tendência por candle
  const total = (x: Candle[]) => x.at(-1)!.close / x[0].close;
  assert.ok(Math.abs(total(a) - total(c)) < 1e-9);
  assert.ok(Math.abs(total(shuffleCandles(c, rng(1), 1.001)) / (total(c) * 1.001 ** 299) - 1) < 1e-9);
  assert.notDeepEqual(a.map((x) => x.close), c.map((x) => x.close));
});

test('intervalo por reamostragem de meses', () => {
  const same = bootstrapMean([[2, 2], [2], [2, 2, 2]], rng(1), 500)!;
  assert.deepEqual(same, { low: 2, high: 2, notAbove: 0 });
  const noisy = bootstrapMean(Array.from({ length: 24 }, (_, i) => [i % 2 ? 1 : -1, i % 2 ? 1.2 : -0.8]), rng(1), 2000)!;
  assert.ok(noisy.low < 0.1 && noisy.high > 0.1 && noisy.low < noisy.high);
  assert.ok(noisy.notAbove > 0.05 && noisy.notAbove < 0.6);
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
  assert.equal(r.mode, 'symbol'); assert.equal(r.bova, null); assert.equal(r.v, TEST_VERSION);
  assert.ok(Math.abs(r.meanPct! - r.ruler.meanPct! - r.ruler.edgePct!) < 1e-9, 'vantagem = média - régua');
  assert.equal(r.years.reduce((a, y) => a + y.n, 0), r.n); assert.equal(r.years[0].year, 2020);
  assert.ok(r.avgBars === 1 && r.perPaperYear! > 50 && r.sums.length === 0);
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

test('BOVA11 nas mesmas datas: só no diário, só como informação, e as contas', () => {
  const c = series(1500, 21, 1.2), bova = series(1500, 77, 0);
  const d = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '1d', bova });
  // com ou sem o BOVA11, os critérios, o veredito e o resto do teste são os mesmos
  const without = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '1d' });
  assert.deepEqual(d.criteria, without.criteria); assert.equal(d.verdict, without.verdict); assert.equal(d.totalReturnPct, without.totalReturnPct);
  assert.ok(d.bova && d.bova.trades > 100 && d.bova.edgePct != null && d.bova.holdPct != null);
  assert.ok(d.series.every((x) => x.b != null));
  const edge = d.bova!.edgePct!;
  // conferência à mão: a média de (operação - BOVA11) tem de bater com o que as operações mostram
  const bovaDay = new Map(bova.map((x) => [Math.floor((x.time - 3 * 3600) / DAY), x]));
  const diffs = d.trades.map((t) => { const a = bovaDay.get(Math.floor((t.entryTime - 3 * 3600) / DAY)), z = bovaDay.get(Math.floor((t.exitTime - 3 * 3600) / DAY)); return t.retPct - ((t.reason === 'tempo' ? z!.open : z!.close) / a!.open - 1 - 0.002) * 100; });
  assert.equal(d.trades.length, 200);
  assert.ok(Math.abs(diffs.reduce((x, y) => x + y, 0) / diffs.length - edge) < 1.5, 'mesma ordem de grandeza nas últimas 200');
  const intraday = testStrategy([paper(c)], bullish, 'symbol', { timeframe: '15m', bova });
  assert.equal(intraday.bova, null);
});

test('CDI nos mesmos dias: só informa, e some se a série não cobre todas as operações', () => {
  const papers = ['AAAA3', 'BBBB4'].map((s, k) => paper(series(600, 100 + k, 1.2), s)), day = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10);
  const cdi = papers[0].candles.map((c, i): [string, number] => [day(c.time), i % 2 ? 0.05 : 0.04]), three: Strategy = { ...bullish, exit: { ...bullish.exit, maxBars: 3 } };
  const go = (rates: typeof cdi | null) => testStrategy(papers, three, 'universe', { timeframe: '1d', placebo: false, cdi: rates }), r = go(cdi);
  const hand = paperTrades(papers[0].candles, three).trades.concat(paperTrades(papers[1].candles, three).trades).map((t) => { let f = 1; for (let i = t.entryIdx; i < t.exitIdx; i++) f *= 1 + (i % 2 ? 0.05 : 0.04) / 100; return (f - 1) * 100; });
  assert.ok(Math.abs(r.cdi!.meanPct - hand.reduce((a, b) => a + b, 0) / hand.length) < 1e-9); assert.equal(r.cdi!.totalPct, null);
  assert.deepEqual({ ...r, cdi: null }, go(null), 'nada mais muda');
  assert.equal(go(cdi.slice(300)).cdi, null); assert.equal(go([]).cdi, null);
  const one = testStrategy([papers[0]], three, 'symbol', { timeframe: '1d', placebo: false, cdi }), own = hand.slice(0, one.n);
  assert.ok(Math.abs(one.cdi!.totalPct! - (own.reduce((a, x) => a * (1 + x / 100), 1) - 1) * 100) < 1e-9);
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

test('universo: um papel que some por semanas volta como outro, e grupamento de 15 para 1 não vira ganho', () => {
  const base = series(700, 41).map((c, i) => ({ ...c, symbol: 'SOME3', dismes: 100, financial: 1e8, time: c.time + (i >= 350 ? 400 * DAY : 0) }));
  const u = buildUniverse(new Map([['SOME3', base]]), 252, 5);
  assert.deepEqual(u.map((p) => [p.symbol, p.candles.length]), [['SOME3', 350], ['SOME3', 350]]);
  const r = testStrategy(u, bullish, 'universe', { timeframe: '1d', placebo: false });
  assert.equal(r.papers, 1);
  assert.ok(r.trades.every((t) => t.exitTime - t.entryTime < 15 * DAY), 'nenhuma operação atravessa o buraco');
  // some por poucos dias: continua o mesmo trecho
  assert.equal(buildUniverse(new Map([['SOME3', base.map((c, i) => ({ ...c, time: T0 + (i + (i >= 350 ? 10 : 0)) * DAY }))]]), 252, 5).length, 1);
  const grouped = series(600, 42).map((c, i) => { const f = i >= 400 ? 14.8 : 1; return { ...c, open: c.open * f, high: c.high * f, low: c.low * f, close: c.close * f, symbol: 'GRUP3', dismes: i >= 400 ? 101 : 100, financial: 1e8 }; });
  const [g] = buildUniverse(new Map([['GRUP3', grouped]]), 252, 5);
  assert.ok(Math.abs(g.candles[400].open / g.candles[399].close - 1) < 0.05, `salto ${g.candles[400].open / g.candles[399].close}`);
  assert.ok(isStock('PETR4') && isStock('TAEE11') && !isStock('IBOV11') && !isStock('BOVA39'));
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
  assert.ok(r.sums.length <= 301 && Math.abs(r.sums.at(-1)!.s - r.meanPct! * r.n) < 1e-6 && Math.abs(r.sums.at(-1)!.r - r.ruler.meanPct! * r.n) < 1e-6, 'a curva termina na soma das operações');
  assert.equal(testStrategy(papers, bullish, 'universe', { timeframe: '1d', placebo: false }).placebo.runs, 0);
});

test('o teste em turnos dá o mesmo resultado, e solta o processo no meio', async () => {
  const papers = ['AAAA3', 'BBBB4', 'CCCC3', 'DDDD4'].map((s, k) => paper(series(1200, 100 + k, 1.2), s));
  let turns = 0, on = true;
  const count = () => { turns++; if (on) setImmediate(count); };
  setImmediate(count);
  const got = await testStrategyInTurns(papers, bullish, 'universe', { timeframe: '1d' });
  on = false;
  assert.deepEqual(got, testStrategy(papers, bullish, 'universe', { timeframe: '1d' }));
  assert.ok(turns > 1, `${turns} turnos`);
  assert.deepEqual(await testStrategyInTurns([papers[0]], bullish, 'symbol', { timeframe: '1d' }), testStrategy([papers[0]], bullish, 'symbol', { timeframe: '1d' }));
});

test('a base cresceu para trás: o corte devolve os candles e a lista do dia que o teste antigo viu', () => {
  const rows = (symbol: string, n: number, fin: number, from = 0): UniverseRow[] => series(n, fin).map((c, i) => ({ ...c, time: T0 + (from + i) * DAY, symbol, dismes: 100, financial: fin * (1 + ((from + i) % 9) / 10) }));
  const all = [rows('AAAA3', 900, 50), rows('BBBB4', 900, 48), rows('CCCC3', 900, 45), rows('NOVA3', 300, 60, 600), rows('RASA3', 200, 90, 700)], start = 400;
  const base = (r: UniverseRow[][]) => buildUniverse(new Map(r.map((x) => [x[0].symbol, x])), 252, 2);
  const old = base(all.map((r) => r.filter((x) => x.time >= T0 + start * DAY))), from = T0 + start * DAY, to = T0 + 899 * DAY;
  const cut = base(all).map((p) => cutPaper(p, from, to, 252));
  assert.ok(base(all)[0].eligible.slice(0, start).some(Boolean), 'na base longa o papel entra na lista antes');
  for (const p of old) {
    const c = cut.find((x) => x.symbol === p.symbol)!;
    assert.deepEqual(c.candles, p.candles); assert.deepEqual(c.eligible, p.eligible);
    assert.deepEqual(paperTrades(c.candles, bullish, c.eligible).trades, paperTrades(p.candles, bullish, p.eligible).trades);
  }
  assert.deepEqual(cutPaper(paper(series(10, 1)), T0 + 3 * DAY, T0 + 5 * DAY).candles.map((x) => (x.time - T0) / DAY), [3, 4, 5]);
  assert.deepEqual(cutPaper(paper(series(10, 1)), T0 + 30 * DAY, T0 + 50 * DAY).candles, [], 'o trecho acabou antes do teste');
});

/** Preços sorteados, com tendências próprias bem diferentes: não há nada a prever além do que já aconteceu. */
const random = (n: number) => Array.from({ length: n }, (_, i) => paper(series(900, 500 + i).map((x, j) => { const f = Math.exp(j * (i % 2 ? 0.0012 : -0.0012)); return { ...x, open: x.open * f, high: x.high * f, low: x.low * f, close: x.close * f }; }), `P${i}`));

test('placebo do universo: uma regra de tendência não ganha por achar os papéis que subiram no período', () => {
  const trend: Strategy = exits([{ conds: [{ t: 'above_ma', ma: 'sma', n: 50 }, { t: 'break_high', n: 5 }] }], { maxBars: 20 });
  const papers = random(40), r = testStrategy(papers, trend, 'universe', { timeframe: '1d' });
  assert.ok(r.n > 300);
  // aqui as tendências são fixas: a regra acha mesmo os papéis que sobem, e os sorteios (todos com a tendência média) não
  assert.ok(r.meanPct! > 0.8 && Math.abs(r.placebo.meanPct! + 0.2) < 0.5, `real ${r.meanPct}, sorteios ${r.placebo.meanPct}`);
  assert.equal(r.placebo.beats, 1);
});

test('um papel com menos de um ano de histórico: inconclusiva, mesmo com operações de sobra e tudo a favor', () => {
  const full = testStrategy([paper(series(1500, 21, 1.2))], bullish, 'symbol', { timeframe: '1d' });
  const r = testStrategy([paper(series(300, 21, 1.2))], bullish, 'symbol', { timeframe: '1d' });
  assert.equal(full.verdict, 'aprovada');
  assert.ok(r.n >= r.minTrades && r.criteria.find((c) => c.id === 'media')!.ok);
  assert.equal(r.verdict, 'inconclusiva');
  // o prazo conta em dias, não em candles: 5.000 candles de 5 minutos são poucos meses
  const c5 = series(5000, 21, 1.2).map((x, i) => ({ ...x, time: T0 + i * 300 }));
  assert.equal(testStrategy([paper(c5)], bullish, 'symbol', { timeframe: '5m', placebo: false }).verdict, 'inconclusiva');
});

test('o que há de um papel para testar: sem dados, menos de um ano, poucos candles, parado e em ordem', () => {
  const at = (n: number, step = DAY) => series(n, 3).map((x, i) => ({ ...x, time: T0 + i * step })), end = (c: Candle[]) => c.at(-1)!.time + DAY;
  const level = (c: Candle[], tf: Parameters<typeof paperData>[1], now = c.length ? end(c) : T0) => paperData(c, tf, now).level;
  assert.deepEqual(paperData([], '1d', T0), { candles: 0, from: null, to: null, noVolume: 0, level: 'none' });
  assert.equal(level(at(59), '1d'), 'none');
  assert.equal(level(at(60), '1d'), 'short');
  assert.equal(level(at(5000, 300), '5m'), 'short', 'muitos candles, poucos dias');
  assert.equal(level(at(261, 7 * DAY), '1wk'), 'few');
  const good = at(1000);
  assert.equal(level(good, '1d'), 'ok');
  assert.equal(level(good, '1d', end(good) + 16 * DAY), 'ok', 'um feriado longo não conta como parado');
  assert.equal(level(good, '1d', end(good) + 30 * DAY), 'ended');
  assert.equal(level(at(700, 30 * DAY), '1mo', T0 + 699 * 30 * DAY + 61 * DAY), 'ok', 'o último candle mensal fechado começou há dois meses');
  assert.equal(paperData(good.map((x, i) => (i % 10 ? x : { ...x, volume: 0 })), '1d', end(good)).noVolume, 0.1);
});

test('quantas operações esperar em um papel, e quais regras olham volume', () => {
  const slow: Strategy = exits([{ conds: [{ t: 'above_ma', ma: 'sma', n: 200 }] }], { maxBars: 5 });
  assert.equal(expectedTrades(slow, 2.52, 1200), 10); // 1.000 candles depois da média de 200, a 0,01 por candle
  assert.equal(expectedTrades(slow, 2.52, 150), 0);
  assert.deepEqual([bullish, stopTarget].map(usesVolume), [false, true]);
  assert.equal(usesVolume(exits(UP, { when: [{ t: 'indicator', id: 'obv' }] })), true);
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
  const all = simulate(c, c.map((x) => x.close > x.open), c.map(() => false), DEFAULT_OPTS, strategyPlan(c, bullish));
  assert.ok(all.trades.length > res.trades.length);
});
