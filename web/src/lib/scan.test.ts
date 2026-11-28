import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScanLine, scanSymbol, MIN_CANDLES, type ScanRow } from './scan';

// linha real do arquivo da B3 (PETR4, 26/11/2026)
const REAL = '012026112602PETR4       010PETROBRAS   PN      N2   R$  000000000426100000000044000000000004232000000000428200000000043190000000004307000000000431957597000000000043533300000000186418865200000000000000009999123100000010000000000000BRPETRACNPR6230';

test('lê ação do lote padrão com o volume financeiro', () => {
  const r = parseScanLine(REAL)!;
  assert.equal(r.symbol, 'PETR4');
  assert.equal(r.financial, 1864188652);
});
test('ignora o que não é ação do lote padrão', () => {
  for (const bdi of ['12', '14', '96']) assert.equal(parseScanLine(REAL.slice(0, 10) + bdi + REAL.slice(12)), null);
});

// 70 dias caindo e uma virada forte no último: cruza a média móvel para cima
const rows = (financial = 5e6): ScanRow[] => Array.from({ length: 70 }, (_, i) => {
  const close = i === 69 ? 120 : 100 - i * 0.5, open = i === 69 ? 66 : close + 0.2;
  return { symbol: 'TEST3', time: (i + 1) * 86400, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 1000, financial, dismes: 1 };
});

test('acha o sinal do último pregão', () => {
  const item = scanSymbol(rows(), 70 * 86400)!;
  assert.ok(item.signals.some((s) => s.id === 'sma20' && s.side === 1));
  assert.equal(item.candles, 70);
  assert.ok(!item.signals.some((s) => s.id === 'vwap')); // não vale no diário
  assert.ok(item.changePct! > 80);
});
test('fica de fora: não negociou no dia, pouca liquidez ou pouco histórico', () => {
  assert.equal(scanSymbol(rows(), 71 * 86400), null);
  assert.equal(scanSymbol(rows(1000), 70 * 86400), null);
  assert.equal(scanSymbol(rows().slice(-(MIN_CANDLES - 1)), 70 * 86400), null);
});
