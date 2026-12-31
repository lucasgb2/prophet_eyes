import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scales, sessionsOf, type OfficialDay } from './intraday';
import { brDayNo } from './strategy';
import type { Candle } from './types';

const T0 = Date.UTC(2026, 11, 28, 13) / 1000; // 10:00 de Brasília
/** Um pregão de três candles entre 38,20 e 39,10, com os preços multiplicados por `k`. */
const session = (day: number, k = 1): Candle[] => [[38.5, 39.1, 38.4, 39], [39, 39.05, 38.6, 38.7], [38.7, 38.8, 38.2, 38.3]]
  .map(([open, high, low, close], i) => ({ time: T0 + day * 86400 + i * 300, open: open * k, high: high * k, low: low * k, close: close * k, volume: 1000 / k }));
const official = (day: number, o: Partial<OfficialDay> = {}): [number, OfficialDay] => [brDayNo(T0) + day, { symbol: 'AAAA3', high: 39.1, low: 38.2, ...o }];

test('guarda o pregão que bate com o arquivo, com preços em centavos', () => {
  const noisy = session(0).map((c) => ({ ...c, high: c.high + 1.5e-7 })); // o Yahoo manda 39,10000015
  const { good, bad } = sessionsOf(noisy, new Map([official(0)]));
  assert.deepEqual(bad, []);
  assert.deepEqual(good, [{ day: brDayNo(T0), symbol: 'AAAA3', candles: session(0).map((c) => ({ ...c, volume: 1000 })) }]);
});

test('o leilão pode alargar a faixa oficial, e o Yahoo pode passar um pouco dela', () => {
  for (const o of [{ high: 41 }, { low: 36 }, { high: 38.6 }, { low: 38.7 }]) {
    const { good } = sessionsOf(session(0), new Map([official(0, o)]));
    assert.deepEqual(good[0]?.candles.map((c) => c.close), [39, 38.7, 38.3], JSON.stringify(o));
  }
});

test('no dia de leilão, a proporção é a do vizinho em que ela cabe', () => {
  const day = (d: number, k: number, wide = 0) => ({ day: d, down: k, up: k * (1 + wide) });
  // bonificação de 10% no dia 3: até o dia 2 o Yahoo já vem ajustado
  const k = scales([day(0, 1.1), day(1, 1.1, 0.04), day(2, 1.1, 0.04), day(3, 1, 0.04), day(4, 1)]);
  assert.deepEqual([...k].sort((a, b) => a[0] - b[0]), [[0, 1.1], [1, 1.1], [2, 1.1], [3, 1], [4, 1]]);
});

test('o pregão de hoje, que ainda não está no arquivo, fica para depois', () => {
  const { good, bad } = sessionsOf([...session(0), ...session(1)], new Map([official(0)]));
  assert.deepEqual(good.map((s) => s.day), [brDayNo(T0)]);
  assert.deepEqual(bad, []);
});

test('desfaz o ajuste do Yahoo por desdobramento, grupamento e bonificação', () => {
  for (const k of [1 / 2, 1 / 5, 10, 1 / 1.1, 1 / 1.05]) {
    const { good } = sessionsOf(session(0, k), new Map([official(0)]));
    assert.equal(good.length, 1, `proporção ${k}`);
    good[0].candles.forEach((c, i) => {
      for (const f of ['open', 'high', 'low', 'close', 'volume'] as const) assert.ok(Math.abs(c[f] - session(0)[i][f]) < 1e-3, `${f} ${c[f]} na proporção ${k}`);
    });
  }
});

test('preços que não são os do pregão ficam de fora, sem levar os outros dias', () => {
  const { good, bad } = sessionsOf([...session(0), ...session(1)], new Map([official(0, { high: 45 }), official(1)]));
  assert.deepEqual(bad, [brDayNo(T0)]);
  assert.deepEqual(good.map((s) => s.day), [brDayNo(T0) + 1]);
});

test('cada dia fica com o código que o papel tinha nele', () => {
  const { good } = sessionsOf([...session(0), ...session(1)], new Map([official(0, { symbol: 'VELH3' }), official(1)]));
  assert.deepEqual(good.map((s) => s.symbol), ['VELH3', 'AAAA3']);
});
