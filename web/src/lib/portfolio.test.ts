import test from 'node:test';
import assert from 'node:assert/strict';
import { currencyOf, hitKey, hitOf, hitText, summarize, toStopPct, type Position } from './portfolio';

const pos = (o: Partial<Position> = {}): Position => ({ id: 1, market: 'b3', symbol: 'PETR4', qty: 100, entryPrice: 40, entryTime: 0, stopLoss: 38, stopGain: 46, price: 41, ...o });

test('detecta stop loss e stop gain, inclusive no preço exato', () => {
  assert.equal(hitOf(pos()), null);
  assert.equal(hitOf(pos({ price: 38 })), 'loss');
  assert.equal(hitOf(pos({ price: 46 })), 'gain');
  assert.equal(hitOf(pos({ price: null })), null);
  assert.equal(hitOf(pos({ price: 1, stopLoss: null })), null);
});

test('totais: resultado atual, nos stops e posições sem stop', () => {
  const [t] = summarize([pos(), pos({ id: 2, symbol: 'VALE3', qty: 10, entryPrice: 60, price: 66, stopLoss: null })]);
  assert.equal(t.count, 2); assert.equal(t.invested, 4600);
  assert.ok(Math.abs(t.open - (96 + 59.4)) < 1e-9);
  assert.ok(Math.abs(t.atStops - -204) < 1e-9);      // 100 × (38 − 40) − custo
  assert.equal(t.fromNow, 300);                       // 100 × (41 − 38)
  assert.equal(t.noStop, 1); assert.equal(t.noStopValue, 660);
});

test('preço já abaixo do stop vale o preço atual; stop acima da compra trava lucro', () => {
  assert.ok(Math.abs(summarize([pos({ price: 36 })])[0].atStops - -404) < 1e-9);
  assert.ok(summarize([pos({ price: 45, stopLoss: 43 })])[0].atStops > 0);
  assert.ok(toStopPct(pos({ price: 36 }))! < 0);
});

test('moedas separadas; par em real conta como R$', () => {
  assert.equal(currencyOf({ market: 'binance', symbol: 'BTCBRL' }), 'R$');
  assert.deepEqual(summarize([pos(), pos({ market: 'binance', symbol: 'BTCUSDT' })]).map((t) => t.currency), ['R$', 'USDT']);
});

test('aviso repete só no dia seguinte ou se o stop mudar', () => {
  const day = Date.parse('2026-11-30T15:00:00Z');
  const k = hitKey(pos({ price: 37 }), 'loss', day);
  assert.equal(hitKey(pos({ price: 36 }), 'loss', day + 3600_000), k);
  assert.notEqual(hitKey(pos({ price: 37 }), 'loss', day + 86400_000), k);
  assert.notEqual(hitKey(pos({ price: 37, stopLoss: 39 }), 'loss', day), k);
  assert.match(hitText(pos({ price: 37 }), 'loss').title, /PETR4: stop loss atingido/);
});
