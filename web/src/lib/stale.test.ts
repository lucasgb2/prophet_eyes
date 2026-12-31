import test from 'node:test';
import assert from 'node:assert/strict';
import { candleLabel, candlesLate } from './stale';

const at = (s: string) => Date.parse(`${s}-03:00`) / 1000; // horário de Brasília
const fri = at('2026-11-27T16:45:00'); // sexta
const late = (last: number, tf: Parameters<typeof candlesLate>[1], now: string) => candlesLate(last, tf, at(now), false);

test('depois da abertura de segunda, o candle de sexta está atrasado', () => {
  assert.equal(late(fri, '15m', '2026-11-30T10:01:00'), true);
  assert.equal(late(at('2026-11-27T00:00:00'), '1d', '2026-11-30T10:31:00'), true);
});

test('fim de semana e antes da abertura, o último pregão está em dia', () => {
  assert.equal(late(fri, '15m', '2026-11-29T20:00:00'), false);
  assert.equal(late(fri, '15m', '2026-11-30T09:59:00'), false);
  assert.equal(late(at('2026-11-27T00:00:00'), '1d', '2026-11-30T09:00:00'), false);
});

test('durante o pregão tolera dois períodos e a folga', () => {
  const c = at('2026-11-30T10:30:00');
  assert.equal(late(c, '15m', '2026-11-30T11:05:00'), false);
  assert.equal(late(c, '15m', '2026-11-30T11:15:00'), true);
  assert.equal(late(at('2026-11-30T17:45:00'), '15m', '2026-11-30T20:00:00'), false);
});

test('semanal e mensal', () => {
  const week = at('2026-11-23T00:00:00'), month = at('2026-11-03T00:00:00');
  assert.equal(late(week, '1wk', '2026-11-27T12:00:00'), false);
  assert.equal(late(week, '1wk', '2026-11-30T12:00:00'), true);
  assert.equal(late(month, '1mo', '2026-11-30T12:00:00'), false);
  assert.equal(late(month, '1mo', '2026-12-01T12:00:00'), true);
});

test('mercado 24 h', () => {
  const c = at('2026-11-29T10:00:00');
  assert.equal(candlesLate(c, '60m', at('2026-11-29T11:30:00'), true), false);
  assert.equal(candlesLate(c, '60m', at('2026-11-29T12:30:00'), true), true);
});

test('rótulo com hora só no intradiário', () => {
  assert.match(candleLabel(fri, '15m'), /27\/11.*16:45/);
  assert.doesNotMatch(candleLabel(fri, '1d'), /16:45/);
  // o ano só aparece quando não é o de agora
  assert.doesNotMatch(candleLabel(fri, '1d', at('2026-12-31T23:00:00')), /2026/);
  assert.match(candleLabel(fri, '1d', at('2027-01-01T01:00:00')), /27\/11\/2026/);
});
