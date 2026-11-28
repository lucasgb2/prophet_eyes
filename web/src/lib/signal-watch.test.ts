import test from 'node:test';
import assert from 'node:assert/strict';
import { latestSignal, latestSignals, signalBody, signalKey, signalTitle } from './signal-watch';
import type { Candle } from './types';

// 60 candles estáveis em 100 e o último salta para 110: cruza acima da média móvel de 20
const mk = (t0: number): Candle[] => Array.from({ length: 61 }, (_, i) => { const p = i < 60 ? 100 : 110; return { time: t0 + i * 86400, open: p, high: p + 1, low: p - 1, close: p, volume: 1 }; });

test('sinal no último candle é detectado', () => {
  const c = mk(1_700_000_000), now = c.at(-1)!.time + 3600;
  const f = latestSignal(c, 'sma20', '1d', now);
  assert.equal(f?.side, 1); assert.equal(f?.sideText, 'compra');
  assert.match(signalKey('b3|PETR4|1d', f!), /sma20\|\d+\|1$/);
});
test('candle velho demais não avisa', () => {
  const c = mk(1_700_000_000);
  assert.equal(latestSignal(c, 'sma20', '1d', c.at(-1)!.time + 6 * 86400), null);
});
test('sem sinal no último candle não avisa', () => {
  const c = mk(1_700_000_000).slice(0, 60);
  assert.equal(latestSignal(c, 'sma20', '1d', c.at(-1)!.time + 60), null);
});
test('sino único: junta todos os indicadores num aviso', () => {
  const c = mk(1_700_000_000), now = c.at(-1)!.time + 3600;
  const fired = latestSignals(c, '1d', now);
  assert.ok(fired.length > 1);
  assert.ok(!fired.some((f) => f.id === 'vwap'), 'VWAP não dá sinal no diário');
  assert.match(signalTitle('PETR4', '1d', fired), /PETR4 · 1d: possível compra/);
  assert.match(signalBody(fired), /Sinal de compra: .*Média móvel 20/);
});
