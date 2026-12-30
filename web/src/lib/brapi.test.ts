import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrapiQuote } from './brapi';
import { parseYfCandles } from './yf';

const NOW = 1_798_900_000;

test('brapi: lê preço, fechamento anterior, variação e hora', () => {
  const q = parseBrapiQuote({ results: [{ regularMarketPrice: 42.11, regularMarketPreviousClose: 41.63, regularMarketChangePercent: 1.15, regularMarketTime: new Date((NOW - 120) * 1000).toISOString() }] }, 'PETR4', NOW);
  assert.deepEqual(q, { symbol: 'PETR4', price: 42.11, previousClose: 41.63, changePct: 1.15, source: 'brapi', fetchedAt: NOW - 120 });
});

test('brapi: sem variação calcula pelo fechamento anterior; hora ruim vira "agora"', () => {
  const q = parseBrapiQuote({ results: [{ regularMarketPrice: 50, regularMarketPreviousClose: 40, regularMarketTime: 'ontem' }] }, 'VALE3', NOW);
  assert.equal(q.changePct, 25);
  assert.equal(q.fetchedAt, NOW);
  assert.equal(parseBrapiQuote({ results: [{ regularMarketPrice: 5, regularMarketTime: new Date((NOW + 9999) * 1000).toISOString() }] }, 'X', NOW).fetchedAt, NOW); // hora no futuro
});

test('brapi: sem preço é erro', () => {
  for (const body of [null, {}, { results: [] }, { results: [{}] }, { results: [{ regularMarketPrice: 0 }] }, { results: [{ regularMarketPrice: 'x' }] }])
    assert.throws(() => parseBrapiQuote(body, 'PETR4', NOW), /não trouxe o preço/);
});

test('yfinance: lê candles, descarta linha ruim e ordena', () => {
  const out = parseYfCandles({ candles: [[200, 2, 3, 1, 2.5, 10], [100, 1, 2, 0.5, 1.5, 5], [300, 'x', 1, 1, 1, 1], [400, 0, 1, 1, 1, 1], [500, 1, 1, 1, 1, null], 'lixo', [1, 2]] });
  assert.deepEqual(out.map((c) => c.time), [100, 200, 500]);
  assert.equal(out[2].volume, 0);
  assert.throws(() => parseYfCandles({ candles: [] }), /não trouxe candles/);
  assert.throws(() => parseYfCandles(null), /não trouxe candles/);
});
