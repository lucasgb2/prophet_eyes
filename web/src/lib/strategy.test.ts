import test from 'node:test';
import assert from 'node:assert/strict';
import { atr, ema, INDICATORS, rsi, sma } from './indicators';
import { COND_TYPES, EXAMPLE_STRATEGY, EXIT_COND_TYPES, newCond, strategyPlan, strategySignals, unfit, usesMarket, validateStrategy, warmup, type Cond, type Exit, type Strategy } from './strategy';
import { describeCond, describeExit, describeStrategy, summaryLine } from './strategy-text';
import type { Candle } from './types';

const exit = { stopPct: 4, targetPct: 8, maxBars: null };
const one = (...conds: Cond[]): Strategy => ({ steps: [{ conds }], window: 5, exit });
const seq = (window: number, ...steps: Cond[][]): Strategy => ({ steps: steps.map((conds) => ({ conds })), window, exit });

/** Gerador pseudoaleatório fixo (os testes não podem mudar de um dia para o outro). */
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
function walk(n: number, seed: number): Candle[] {
  const r = rng(seed); let p = 50;
  return Array.from({ length: n }, (_, i) => {
    const open = p * (1 + (r() - 0.5) * 0.01), close = open * (1 + (r() - 0.5) * 0.04);
    const high = Math.max(open, close) * (1 + r() * 0.015), low = Math.min(open, close) * (1 - r() * 0.015);
    p = close;
    return { time: 1_700_000_000 + i * 86400, open, high, low, close, volume: 1000 + Math.floor(r() * 4000) };
  });
}
const candle = (i: number, open: number, high: number, low: number, close: number, volume = 100): Candle => ({ time: 1_700_000_000 + i * 86400, open, high, low, close, volume });
const idx = (a: boolean[]) => a.flatMap((v, i) => (v ? [i] : []));
const withExit = (e: Partial<Exit>): Strategy => ({ ...one({ t: 'bullish' }), exit: { stopPct: null, targetPct: null, maxBars: null, ...e } });

test('validação: aceita o modelo e normaliza o que vem de fora', () => {
  const ok = validateStrategy({ ...EXAMPLE_STRATEGY, lixo: 1, steps: EXAMPLE_STRATEGY.steps.map((s) => ({ ...s, x: 1 })) });
  assert.ok(ok.ok);
  assert.deepEqual(ok.ok && ok.value, EXAMPLE_STRATEGY);
  const loose = validateStrategy({ steps: [{ conds: [{ t: 'bullish', extra: 9 }] }], window: 3, exit: { stopPct: 5 } });
  assert.deepEqual(loose.ok && loose.value, { steps: [{ conds: [{ t: 'bullish' }] }], window: 3, exit: { stopPct: 5, targetPct: null, maxBars: null } });
});

test('validação: recusa o que não faz sentido', () => {
  const bad = (x: unknown, re: RegExp) => { const v = validateStrategy(x); assert.ok(!v.ok); assert.match(!v.ok ? v.error : '', re); };
  bad(null, /inválida/);
  bad({ steps: [], window: 3, exit }, /de 1 a 5 passos/);
  bad({ steps: [{ conds: [] }], window: 3, exit }, /pelo menos uma condição/);
  bad({ steps: [{ conds: [{ t: 'break_ref_high' }] }], window: 3, exit }, /não há passo anterior/);
  bad({ steps: [{ conds: [{ t: 'bullish' }] }], window: 0, exit }, /janela/);
  bad({ steps: [{ conds: [{ t: 'bullish' }] }], window: 3, exit: {} }, /pelo menos uma saída/);
  bad({ steps: [{ conds: [{ t: 'bullish' }] }], window: 3, exit: { stopPct: 80 } }, /stop loss/);
  bad({ steps: [{ conds: [{ t: 'bullish' }] }], window: 3, exit: { maxBars: 1.5 } }, /prazo/);
  bad({ steps: [{ conds: [{ t: 'rsi_range', n: 14, from: 60, to: 40 }] }], window: 3, exit }, /faixa do IFR/);
  bad({ steps: [{ conds: [{ t: 'above_ma', ma: 'wma', n: 20 }] }], window: 3, exit }, /média inválida/);
  bad({ steps: [{ conds: [{ t: 'indicator', id: 'nada' }] }], window: 3, exit }, /indicador desconhecido/);
  bad({ steps: [{ conds: [{ t: 'tipo_novo' }] }], window: 3, exit }, /desconhecido/);
  bad({ steps: Array.from({ length: 3 }, () => ({ conds: Array.from({ length: 6 }, () => ({ t: 'bullish' })) })), window: 3, exit }, /no máximo 15/);
  const s = (cond: object, e: object = exit) => ({ steps: [{ conds: [cond] }], window: 3, exit: e });
  bad(s({ t: 'ma_cross_up', ma: 'ema', n: 21, slow: 9 }), /rápida precisa ter menos/);
  bad(s({ t: 'atr_ratio', n: 50, slow: 7, max: 0.75 }), /ATR rápido/);
  bad(s({ t: 'change', op: 'x', pct: 1 }), /variação inválida/);
  bad(s({ t: 'bullish' }, { stopPct: 4, stop: { t: 'setup' } }), /um só tipo de stop loss/);
  bad(s({ t: 'bullish' }, { stopPct: 4, targetPct: 8, target: { t: 'r', k: 2 } }), /um só tipo de stop gain/);
  bad(s({ t: 'bullish' }, { target: { t: 'r', k: 2 }, maxBars: 5 }), /precisa de um stop loss/);
  bad(s({ t: 'bullish' }, { stop: { t: 'atr', n: 14, k: 0 } }), /stop loss inválido/);
  bad(s({ t: 'bullish' }, { stopAt: 'close', maxBars: 5 }), /precisa de um stop loss/);
  bad(s({ t: 'bullish' }, { stopPct: 4, stopAt: 'open' }), /momento do stop loss/);
  bad(s({ t: 'bullish' }, { when: [{ t: 'bullish' }] }), /não serve para vender/);
  bad(s({ t: 'bullish' }, { when: [{ t: 'break_low', n: 0 }] }), /^venda: /);
  bad(s({ t: 'bullish' }, { when: Array(4).fill({ t: 'break_low', n: 10 }) }), /no máximo 3 condições de venda/);
});

test('a identidade de uma estratégia antiga não muda: campos novos só aparecem quando usados', () => {
  const v = validateStrategy(EXAMPLE_STRATEGY);
  assert.equal(JSON.stringify(v.ok && v.value), '{"steps":[{"conds":[{"t":"touch_ma","ma":"ema","n":21,"tolPct":0.5},{"t":"above_ma","ma":"sma","n":200}]},{"conds":[{"t":"rsi_turn_up","n":14,"from":40,"to":50}]},{"conds":[{"t":"break_ref_high"},{"t":"volume_above","n":20,"mult":1},{"t":"above_ma","ma":"ema","n":21},{"t":"above_ma","ma":"sma","n":200}]}],"window":10,"exit":{"stopPct":4,"targetPct":8,"maxBars":null}}');
  const e = { stop: { t: 'atr', n: 14, k: 3, x: 1 }, target: { t: 'high', n: 2 }, when: [], maxBars: 7 };
  const w = validateStrategy({ ...EXAMPLE_STRATEGY, exit: e });
  assert.deepEqual(w.ok && w.value.exit, { stopPct: null, targetPct: null, maxBars: 7, stop: { t: 'atr', n: 14, k: 3 }, target: { t: 'high', n: 2 } });
  const late = validateStrategy({ ...EXAMPLE_STRATEGY, exit: { ...EXAMPLE_STRATEGY.exit, stopAt: 'close' } });
  assert.deepEqual(late.ok && late.value.exit, { ...EXAMPLE_STRATEGY.exit, stopAt: 'close' });
});

test('toda condição nova já vem válida, com frase própria, e o texto muda quando ela muda', () => {
  const seen = new Set<string>();
  for (const t of COND_TYPES) {
    const v = validateStrategy({ steps: [{ conds: [{ t: 'bullish' }] }, { conds: [newCond(t)] }], window: 5, exit });
    assert.ok(v.ok, `${t}: ${!v.ok && v.error}`);
    seen.add(describeCond(newCond(t), 2));
  }
  assert.equal(seen.size, COND_TYPES.length);
  for (const t of EXIT_COND_TYPES) assert.ok(validateStrategy({ steps: [{ conds: [{ t: 'bullish' }] }], window: 5, exit: { when: [newCond(t)] } }).ok, t);
});

test('condições de um passo: cada uma confere com uma conta feita à parte', () => {
  const c = walk(400, 7), close = c.map((x) => x.close);
  const e = ema(close, 21), s = sma(close, 50), r = rsi(close, 14), v = sma(c.map((x) => x.volume), 20), e9 = ema(close, 9), fast = atr(c, 7), slow = atr(c, 30);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, vol = c.map((x) => x.volume);
  const lowOf = (i: number, n: number) => Math.min(...c.slice(i - n, i).map((x) => x.low));
  const cases: [Cond, (i: number) => boolean][] = [
    [{ t: 'above_ma', ma: 'ema', n: 21 }, (i) => e[i] !== null && c[i].close > e[i]!],
    [{ t: 'below_ma', ma: 'sma', n: 50 }, (i) => s[i] !== null && c[i].close < s[i]!],
    [{ t: 'touch_ma', ma: 'ema', n: 21, tolPct: 0.5 }, (i) => e[i] !== null && c[i].low <= e[i]! * 1.005 && c[i].high >= e[i]! * 0.995],
    [{ t: 'bullish' }, (i) => c[i].close > c[i].open],
    [{ t: 'rsi_range', n: 14, from: 40, to: 55 }, (i) => r[i] !== null && r[i]! >= 40 && r[i]! <= 55],
    [{ t: 'rsi_cross_up', n: 14, level: 45 }, (i) => i > 0 && r[i] !== null && r[i - 1] !== null && r[i - 1]! < 45 && r[i]! >= 45],
    [{ t: 'rsi_turn_up', n: 14, from: 40, to: 50 }, (i) => i > 1 && r[i - 2] !== null && r[i]! > r[i - 1]! && r[i - 1]! <= r[i - 2]! && r[i - 1]! >= 40 && r[i - 1]! <= 50],
    [{ t: 'volume_above', n: 20, mult: 1.5 }, (i) => i > 0 && v[i - 1] !== null && c[i].volume > 1.5 * v[i - 1]!],
    [{ t: 'break_high', n: 10 }, (i) => i >= 10 && c[i].close > Math.max(...c.slice(i - 10, i).map((x) => x.high))],
    [{ t: 'indicator', id: 'macd' }, (i) => INDICATORS.macd.signals(c)[i] > 0],
    [{ t: 'ma_rising', ma: 'sma', n: 50, k: 10 }, (i) => i >= 59 && s[i]! > s[i - 10]!],
    [{ t: 'ma_turn_up', ma: 'ema', n: 9 }, (i) => i >= 10 && e9[i]! > e9[i - 1]! && e9[i - 1]! <= e9[i - 2]!],
    [{ t: 'ma_turn_down', ma: 'ema', n: 9 }, (i) => i >= 10 && e9[i]! < e9[i - 1]! && e9[i - 1]! >= e9[i - 2]!],
    [{ t: 'ma_cross_up', ma: 'ema', n: 9, slow: 21 }, (i) => i >= 21 && e9[i - 1]! <= e[i - 1]! && e9[i]! > e[i]!],
    [{ t: 'ma_cross_down', ma: 'ema', n: 9, slow: 21 }, (i) => i >= 21 && e9[i - 1]! >= e[i - 1]! && e9[i]! < e[i]!],
    [{ t: 'volume_dry', n: 3, base: 20, mult: 0.8 }, (i) => i >= 22 && avg(vol.slice(i - 2, i + 1)) < 0.8 * avg(vol.slice(i - 22, i - 2))],
    [{ t: 'change', op: 'min', pct: 1.5 }, (i) => i > 0 && c[i].close / c[i - 1].close >= 1.015],
    [{ t: 'change', op: 'max', pct: -1.5 }, (i) => i > 0 && c[i].close / c[i - 1].close <= 0.985],
    [{ t: 'close_pos', min: 70 }, (i) => c[i].close >= c[i].low + 0.7 * (c[i].high - c[i].low)],
    [{ t: 'lower_closes', n: 3 }, (i) => i >= 3 && close[i] < close[i - 1] && close[i - 1] < close[i - 2] && close[i - 2] < close[i - 3]],
    [{ t: 'break_low', n: 10 }, (i) => i >= 10 && close[i] < lowOf(i, 10)],
    [{ t: 'false_break', n: 10 }, (i) => i >= 10 && c[i].low < lowOf(i, 10) && close[i] > lowOf(i, 10)],
    [{ t: 'atr_ratio', n: 7, slow: 30, max: 0.95 }, (i) => i >= 29 && fast[i]! <= 0.95 * slow[i]!],
  ];
  for (const [cond, expected] of cases) {
    // com um passo só, sem a regra de "só o primeiro de uma fila" o sinal seria idêntico à condição
    const got = strategySignals(c, { steps: [{ conds: [cond] }], window: 5, exit }).signal;
    const want = c.map((_, i) => expected(i));
    const firstOfRun = want.map((x, i) => x && !(i > 0 && want[i - 1]));
    assert.deepEqual(idx(got), idx(firstOfRun), cond.t);
    assert.ok(want.some(Boolean), `${cond.t}: o teste precisa ter pelo menos um caso verdadeiro`);
  }
});

test('IFR vira para cima: pega o candle depois do ponto mais baixo, e só na faixa pedida', () => {
  // cai, vira, sobe; o ponto mais baixo do IFR é o candle da virada
  const px = [50, 49, 48, 47, 46, 45, 44, 43, 44, 45, 46, 47, 48, 49, 50, 51, 50, 49, 48, 49, 50, 51, 52];
  const c = px.map((p, i) => candle(i, p, p + 0.2, p - 0.2, p));
  const r = rsi(px, 5);
  const low = r.findIndex((x, i) => i > 6 && x !== null && r[i - 1] !== null && x > r[i - 1]!) - 1; // pivô: último antes de subir
  const wide = strategySignals(c, one({ t: 'rsi_turn_up', n: 5, from: 0, to: 100 })).signal;
  assert.ok(wide[low + 1], `o sinal sai no candle ${low + 1}, depois do pivô`);
  const narrow = strategySignals(c, one({ t: 'rsi_turn_up', n: 5, from: 0, to: r[low]! - 1 })).signal;
  assert.ok(!narrow[low + 1], 'pivô fora da faixa não conta');
});

test('passos em ordem: o rompimento só vale depois de uma alta, acima da máxima dela, dentro da janela', () => {
  const s = seq(3, [{ t: 'bullish' }], [{ t: 'break_ref_high' }]);
  const base = [
    candle(0, 10, 10.2, 9.5, 9.6),   // baixa
    candle(1, 9.6, 10.5, 9.5, 10.4), // alta, máxima 10,5
    candle(2, 10.4, 10.6, 10.2, 10.3), // baixa, fecha 10,3 (não rompe)
    candle(3, 10.3, 11.2, 10.3, 11.1), // alta, fecha 11,1 > 10,5: rompe
    candle(4, 11.1, 11.6, 11.0, 11.5), // alta e acima de tudo: mesmo recuo, não repete
    candle(5, 11.5, 11.7, 11.1, 11.2), // baixa
  ];
  const sg = strategySignals(base, s);
  assert.deepEqual(idx(sg.signal), [3]);
  assert.deepEqual(sg.steps[3], [1, 3], 'o primeiro passo foi o candle 1 e o segundo, o do sinal');
  assert.equal(sg.steps[2], null);
  // janela de 1: a cadeia do candle 1 ao 3 (2 de distância) não vale; sobra a alta do 3 com o rompimento do 4
  assert.deepEqual(idx(strategySignals(base, seq(1, [{ t: 'bullish' }], [{ t: 'break_ref_high' }])).signal), [4]);
  assert.deepEqual(idx(strategySignals(base, seq(2, [{ t: 'bullish' }], [{ t: 'break_ref_high' }])).signal), [3]);
  // fora de ordem: o candle que fecha acima de tudo vem antes de qualquer alta (todas as velhas são de baixa)
  const inverted = [candle(0, 10.1, 10.15, 9.95, 10.0), candle(1, 10.0, 10.05, 9.75, 9.8), candle(2, 9.8, 9.85, 9.65, 9.7), candle(3, 9.7, 10.0, 9.7, 9.9)];
  assert.deepEqual(idx(strategySignals(inverted, s).signal), []);
});

test('passos em ordem: o candle de referência é o mais recente do passo anterior', () => {
  // duas altas seguidas de máximas diferentes: vale a máxima da mais recente
  const s = seq(6, [{ t: 'bullish' }], [{ t: 'break_ref_high' }]);
  const c = [
    candle(0, 10, 10.2, 9.9, 10.0),
    candle(1, 10.0, 12.0, 10.0, 10.5),  // alta com máxima 12
    candle(2, 10.5, 11.0, 10.4, 10.9),  // alta com máxima 11 (a mais recente)
    candle(3, 10.9, 11.4, 10.8, 11.2),  // fecha 11,2 > 11, mas < 12
  ];
  const sg = strategySignals(c, s);
  assert.deepEqual(idx(sg.signal), [3]);
  assert.deepEqual(sg.steps[3], [2, 3]);
});

test('passos que não dependem do anterior podem cair no mesmo candle', () => {
  const s = seq(5, [{ t: 'bullish' }], [{ t: 'above_ma', ma: 'sma', n: 3 }]);
  const c = [candle(0, 10, 10, 10, 10), candle(1, 10, 10, 10, 10), candle(2, 10, 10, 10, 10), candle(3, 10, 11, 10, 11)];
  const sg = strategySignals(c, s);
  assert.deepEqual(idx(sg.signal), [3]);
  assert.deepEqual(sg.steps[3], [3, 3]);
});

test('o mesmo recuo não gera dois sinais, e um novo primeiro passo reabre', () => {
  const s = seq(8, [{ t: 'bullish' }], [{ t: 'break_ref_high' }]);
  const c = [
    candle(0, 10, 10.5, 9.9, 10.4), candle(1, 10.4, 11, 10.3, 10.9), // alta, alta que rompe: sinal no 1 (ref=0: 10,9 > 10,5)
    candle(2, 10.9, 11.5, 10.8, 11.4),                                // continua: sem novo sinal
    candle(3, 11.4, 11.5, 10.8, 10.9),                                // baixa
    candle(4, 10.9, 11.0, 10.5, 10.6),                                // baixa
    candle(5, 10.6, 11.2, 10.6, 11.1),                                // alta: novo primeiro passo (máxima 11,2)
    candle(6, 11.1, 11.9, 11.0, 11.8),                                // fecha acima: novo sinal
  ];
  assert.deepEqual(idx(strategySignals(c, s).signal), [1, 6]);
});

test('três passos: o caminho guarda o candle de cada um', () => {
  const s = seq(9, [{ t: 'lower_closes', n: 2 }], [{ t: 'bullish' }], [{ t: 'break_ref_high' }]);
  const c = [
    candle(0, 10, 10.1, 9.8, 10), candle(1, 10, 10, 9.6, 9.7), candle(2, 9.7, 9.7, 9.3, 9.4), // duas quedas seguidas: passo 1 no 2
    candle(3, 9.4, 9.8, 9.35, 9.6),                                                             // alta: passo 2
    candle(4, 9.6, 9.75, 9.45, 9.5),                                                            // baixa
    candle(5, 9.5, 10.1, 9.5, 10),                                                              // fecha acima de 9,8? sim, mas também é alta: o passo 2 mais recente antes dele é o 3
  ];
  const sg = strategySignals(c, s);
  assert.deepEqual(idx(sg.signal), [5]);
  assert.deepEqual(sg.steps[5], [2, 3, 5]);
  // stop na mínima da montagem: do candle 2 ao 5
  assert.deepEqual(strategyPlan(c, { ...s, exit: { stopPct: null, targetPct: null, maxBars: null, stop: { t: 'setup' }, target: { t: 'r', k: 2 } } }).levels(5, 10), { stop: 9.3, target: 10 + 2 * (10 - 9.3) });
});

test('plano de saída: cada tipo de stop e de alvo, e nada de comprar sem conseguir calcular o stop', () => {
  const c = walk(60, 5), a = atr(c, 14), i = 40, px = 50;
  const lv = (e: Partial<Exit>, k = i) => strategyPlan(c, withExit(e)).levels(k, px);
  assert.deepEqual(lv({ stopPct: 4, targetPct: 8 }), { stop: 48, target: 54 });
  assert.deepEqual(lv({ maxBars: 5 }), { stop: null, target: null });
  const low10 = Math.min(...c.slice(i - 9, i + 1).map((x) => x.low));
  assert.deepEqual(lv({ stop: { t: 'low', n: 10 }, target: { t: 'r', k: 3 } }), { stop: low10, target: px + 3 * (px - low10) });
  assert.deepEqual(lv({ stop: { t: 'atr', n: 14, k: 2 } }), { stop: px - 2 * a[i]!, target: null });
  assert.equal(lv({ stop: { t: 'atr', n: 14, k: 2 } }, 5), null, 'sem ATR ainda');
  assert.equal(lv({ stop: { t: 'low', n: 10 } }, 5), null, 'sem 10 candles ainda');
  const dyn = strategyPlan(c, withExit({ target: { t: 'high', n: 2 }, maxBars: 7 }));
  assert.equal(dyn.targetAt(i), Math.max(c[i - 1].high, c[i - 2].high), 'a máxima dos 2 anteriores, sem o próprio candle');
  assert.equal(dyn.targetAt(1), null);
  assert.equal(dyn.maxBars, 7);
  // venda por condição: qualquer uma basta, e o indicador vale pelo sinal de venda
  const macd = INDICATORS.macd.signals(c), sell = strategyPlan(c, withExit({ when: [{ t: 'break_low', n: 10 }, { t: 'indicator', id: 'macd' }] })).sell;
  assert.deepEqual(idx(sell), c.flatMap((x, k) => ((k >= 10 && x.close < Math.min(...c.slice(k - 10, k).map((y) => y.low))) || macd[k] < 0 ? [k] : [])));
  assert.ok(sell.some(Boolean) && !sell.every(Boolean));
});

test('variação do BOVA11: compara pelo dia, e sem o candle do dia a condição não vale', () => {
  const s = one({ t: 'market_change', op: 'max', pct: -1 }, { t: 'change', op: 'min', pct: 1 });
  const c = [100, 102, 104, 106, 108, 110].map((p, i) => candle(i, p, p, p, p));
  // o mercado cai 2% nos dias 2 e 4 (candles 2 e 4), e o dia 4 não existe no BOVA11
  const m = [100, 101, 98, 99, 97, 99].map((p, i) => ({ ...candle(i, p, p, p, p), time: c[i].time - 7 * 3600 })); // outro horário, mesmo dia de Brasília
  assert.deepEqual(idx(strategySignals(c, s, m).signal), [2, 4]);
  assert.deepEqual(idx(strategySignals(c, s, m.filter((_, i) => i !== 4)).signal), [2]);
  assert.deepEqual(idx(strategySignals(c, s).signal), [], 'sem o BOVA11 não há sinal');
  assert.ok(usesMarket(s) && !usesMarket(EXAMPLE_STRATEGY));
  assert.match(unfit(s, 'binance', '1d')!, /BOVA11/); assert.match(unfit(s, 'b3', '15m')!, /BOVA11/); assert.equal(unfit(s, 'b3', '1d'), null);
  assert.match(unfit(one({ t: 'indicator', id: 'vwap' }), 'b3', '1d')!, /VWAP/); assert.equal(unfit(EXAMPLE_STRATEGY, 'binance', '15m'), null);
});

test('sem olhar o futuro: o sinal de um candle é o mesmo com ou sem os candles seguintes', () => {
  const strategies = [EXAMPLE_STRATEGY, seq(6, [{ t: 'rsi_cross_up', n: 14, level: 40 }], [{ t: 'break_ref_high' }, { t: 'bullish' }]), one({ t: 'above_ma', ma: 'ema', n: 10 }, { t: 'volume_above', n: 5, mult: 1 }),
    // toda condição, sozinha, e com a saída usando as de venda
    ...COND_TYPES.filter((t) => t !== 'break_ref_high').map((t): Strategy => ({ ...one(t === 'atr_ratio' ? { t, n: 7, slow: 30, max: 1 } : newCond(t)), exit: { stopPct: null, targetPct: null, maxBars: null, stop: { t: 'atr', n: 14, k: 2 }, target: { t: 'high', n: 3 }, when: EXIT_COND_TYPES.slice(k0(t), k0(t) + 3).map(newCond) } }))];
  for (const [k, s] of strategies.entries()) {
    const c = walk(260, 11 + k), m = walk(260, 99), full = strategyPlan(c, s, m);
    assert.ok(full.signal.some(Boolean) || k === 0, `estratégia ${k} precisa dar algum sinal para o teste valer`);
    for (let i = 0; i < c.length; i += k < 3 ? 1 : 7) {
      const part = strategyPlan(c.slice(0, i + 1), s, m.slice(0, i + 1));
      assert.equal(part.signal[i], full.signal[i], `estratégia ${k}, candle ${i}`);
      assert.deepEqual([part.steps[i], part.sell[i], part.targetAt(i), part.levels(i, 50)], [full.steps[i], full.sell[i], full.targetAt(i), full.levels(i, 50)], `estratégia ${k}, candle ${i}`);
    }
  }
});
/** Alterna os trios de condições de venda, para todas passarem pelo teste. */
function k0(t: string) { return t.length % 2 ? 0 : 3; }

test('descrição em frases e aquecimento', () => {
  const lines = describeStrategy(EXAMPLE_STRATEGY);
  assert.equal(lines[0], 'Passo 1: a faixa do candle tocou na EMA 21 (±0,5%) e fechamento acima da média simples 200.');
  assert.equal(lines[1], 'Passo 2: IFR 14 virou para cima, com o ponto mais baixo entre 40 e 50.');
  assert.match(lines[2], /^Passo 3: fechamento acima da máxima do candle do passo 2 e volume acima de 1× a média dos 20 candles anteriores e fechamento acima da EMA 21 e fechamento acima da média simples 200\.$/);
  assert.equal(lines[3], 'Os passos acontecem nessa ordem, em até 10 candles do primeiro ao último.');
  assert.equal(lines[4], 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss de 4%, stop gain de 8%.');
  assert.equal(warmup(EXAMPLE_STRATEGY), 200);
  const s: Strategy = { steps: [{ conds: [{ t: 'ma_cross_up', ma: 'ema', n: 9, slow: 21 }] }], window: 1, exit: { stopPct: null, targetPct: null, maxBars: 30, stop: { t: 'atr', n: 50, k: 1.5 }, target: { t: 'r', k: 2 }, when: [{ t: 'ma_cross_down', ma: 'ema', n: 9, slow: 21 }, { t: 'indicator', id: 'macd' }] } };
  assert.equal(warmup(s), 50, 'conta também o que a saída precisa');
  assert.deepEqual(describeExit(s), ['stop loss a 1,5× o ATR 50 abaixo da entrada', 'stop gain a 2× o risco', 'venda se EMA 9 cruzou a EMA 21 para baixo', 'venda se sinal de venda: MACD 12/26/9', 'prazo de 30 candles']);
  assert.equal(describeExit(withExit({ stop: { t: 'setup' } }))[0], 'stop loss na mínima do candle do sinal');
  assert.deepEqual(describeExit(withExit({ stopPct: 4, targetPct: 8, stopAt: 'close' })), ['stop loss de 4% (tocou nele, vende no fechamento do candle)', 'stop gain de 8%']);
  assert.equal(describeCond({ t: 'market_change', op: 'max', pct: -1 }, 1), 'BOVA11 com queda de 1% ou mais no dia');
  assert.equal(describeCond({ t: 'change', op: 'max', pct: 2 }, 1), 'candle com variação de no máximo 2%');
  assert.equal(describeCond({ t: 'close_pos', min: 70 }, 1), 'fechamento nos 30% de cima da faixa do candle');
  assert.equal(summaryLine(seq(3, [{ t: 'bullish' }], [{ t: 'break_ref_high' }])), 'candle de alta (fechou acima da abertura) → fechamento acima da máxima do candle do passo 1');
});

test('o código da estratégia não toca em ordens', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['strategy.ts', 'strategy-text.ts', 'strategy-catalog.ts', 'strategy-test.ts', 'strategy-store.ts']) {
    let src = '';
    try { src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'); } catch { continue; }
    assert.ok(!/from '\.\/(trade|binance)[^']*'/.test(src) && !/trade-guard/.test(src), `${f} não pode importar ordens`);
  }
});
