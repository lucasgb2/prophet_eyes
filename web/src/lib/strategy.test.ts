import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, INDICATORS, rsi, sma } from './indicators';
import { describeStrategy, EXAMPLE_STRATEGY, strategySignals, validateStrategy, warmup, type Cond, type Strategy } from './strategy';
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
});

test('condições de um passo: cada uma confere com uma conta feita à parte', () => {
  const c = walk(400, 7), close = c.map((x) => x.close);
  const e = ema(close, 21), s = sma(close, 50), r = rsi(close, 14), v = sma(c.map((x) => x.volume), 20);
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
  assert.equal(sg.start[3], 1, 'o primeiro passo foi o candle 1');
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
  assert.equal(sg.start[3], 2);
});

test('passos que não dependem do anterior podem cair no mesmo candle', () => {
  const s = seq(5, [{ t: 'bullish' }], [{ t: 'above_ma', ma: 'sma', n: 3 }]);
  const c = [candle(0, 10, 10, 10, 10), candle(1, 10, 10, 10, 10), candle(2, 10, 10, 10, 10), candle(3, 10, 11, 10, 11)];
  const sg = strategySignals(c, s);
  assert.deepEqual(idx(sg.signal), [3]);
  assert.equal(sg.start[3], 3);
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

test('sem olhar o futuro: o sinal de um candle é o mesmo com ou sem os candles seguintes', () => {
  const strategies = [EXAMPLE_STRATEGY, seq(6, [{ t: 'rsi_cross_up', n: 14, level: 40 }], [{ t: 'break_ref_high' }, { t: 'bullish' }]), one({ t: 'above_ma', ma: 'ema', n: 10 }, { t: 'volume_above', n: 5, mult: 1 })];
  for (const [k, s] of strategies.entries()) {
    const c = walk(260, 11 + k), full = strategySignals(c, s).signal;
    assert.ok(full.some(Boolean) || k === 0, `estratégia ${k} precisa dar algum sinal para o teste valer`);
    for (let i = 0; i < c.length; i++) assert.equal(strategySignals(c.slice(0, i + 1), s).signal[i], full[i], `estratégia ${k}, candle ${i}`);
  }
});

test('descrição em frases e aquecimento', () => {
  const lines = describeStrategy(EXAMPLE_STRATEGY);
  assert.equal(lines[0], 'Passo 1: a faixa do candle tocou na EMA 21 (±0,5%) e fechamento acima da média simples 200.');
  assert.equal(lines[1], 'Passo 2: IFR 14 virou para cima, com o ponto mais baixo entre 40 e 50.');
  assert.match(lines[2], /^Passo 3: fechamento acima da máxima do candle do passo 2 e volume acima de 1× a média dos 20 candles anteriores e fechamento acima da EMA 21 e fechamento acima da média simples 200\.$/);
  assert.equal(lines[3], 'Os passos acontecem nessa ordem, em até 10 candles do primeiro ao último.');
  assert.equal(lines[4], 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss de 4%, stop gain de 8%.');
  assert.equal(warmup(EXAMPLE_STRATEGY), 200);
});

test('o código da estratégia não toca em ordens', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['strategy.ts', 'strategy-test.ts', 'strategy-store.ts']) {
    let src = '';
    try { src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'); } catch { continue; }
    assert.ok(!/from '\.\/(trade|binance)[^']*'/.test(src) && !/trade-guard/.test(src), `${f} não pode importar ordens`);
  }
});
