import test from 'node:test';
import assert from 'node:assert/strict';
import { describeCandles, describePrice, stamp, type CandlesInput, type PriceInput } from './status-line';

const NOW = Date.parse('2026-12-30T10:30:00-03:00') / 1000;
const price = (o: Partial<PriceInput>): PriceInput => ({ market: 'b3', mode: 'auto', live: true, viaWs: false, nowS: NOW, quote: null, fail: null, ...o });
const candles = (o: Partial<CandlesInput>): CandlesInput => ({ market: 'b3', mode: 'auto', loading: false, nowS: NOW, info: null, fail: null, lateLabel: null, ...o });
const info = (o: object = {}) => ({ source: 'brapi' as const, stale: false, syncedAt: NOW - 60, tried: [], lastLabel: '30/12 10:25', firstLabel: null, ...o });

test('preço: desligado, consultando e erro', () => {
  assert.equal(describePrice(price({ live: false })).level, 'off');
  assert.equal(describePrice(price({})).text, 'Preço: consultando…');
  const e = describePrice(price({ fail: { error: 'Profit: ponte parada · yfinance: sem resposta no prazo', tried: [] } }));
  assert.equal(e.level, 'error');
  assert.match(e.text, /^Preço sem dados — Profit: ponte parada · yfinance/);
});

test('preço: Profit é verde com a idade e o último negócio', () => {
  const l = describePrice(price({ quote: { source: 'profit', fetchedAt: NOW - 4, tradeAt: NOW - 9, tried: [{ source: 'profit', ok: true }] } }));
  assert.equal(l.level, 'ok');
  assert.match(l.text, /^Preço: Profit · há 4 s · último negócio 10:29:51$/);
});

test('preço: fonte de reserva no automático é aviso e diz por que o Profit foi pulado', () => {
  const l = describePrice(price({ quote: { source: 'yfinance', fetchedAt: NOW - 2, tried: [{ source: 'profit', ok: false, error: 'a ponte parou de enviar' }, { source: 'yfinance', ok: true }] } }));
  assert.equal(l.level, 'warn');
  assert.match(l.text, /^Preço: yfinance \(reserva\) · há 2 s — Profit: a ponte parou de enviar$/);
  assert.match(l.title, /pode atrasar/);
});

test('preço: em "Só APIs" o yfinance é a fonte principal (verde) e a brapi é reserva', () => {
  assert.equal(describePrice(price({ mode: 'api', quote: { source: 'yfinance', fetchedAt: NOW - 1, tried: [{ source: 'yfinance', ok: true }] } })).level, 'ok');
  const l = describePrice(price({ mode: 'api', quote: { source: 'brapi', fetchedAt: NOW - 1, tried: [{ source: 'yfinance', ok: false, error: 'Yahoo fora' }, { source: 'brapi', ok: true }] } }));
  assert.equal(l.level, 'warn');
  assert.match(l.text, /brapi \(reserva\).*yfinance: Yahoo fora/);
});

test('preço: aviso de pregão aberto sem negócio no "Só Profit"', () => {
  const l = describePrice(price({ mode: 'profit', quote: { source: 'profit', fetchedAt: NOW - 1, tradeAt: NOW - 600, note: 'pregão aberto, sem negócio há 10 min' } }));
  assert.equal(l.level, 'warn');
  assert.match(l.text, /sem negócio há 10 min$/);
});

test('preço Binance: websocket, consulta e erro', () => {
  assert.match(describePrice(price({ market: 'binance', viaWs: true })).text, /websocket/);
  assert.match(describePrice(price({ market: 'binance', quote: { source: 'binance', fetchedAt: NOW - 3 } })).text, /consulta a cada 5 s · há 3 s/);
  assert.equal(describePrice(price({ market: 'binance', fail: { error: 'Binance: HTTP 418', tried: [] } })).level, 'error');
});

test('candles: carregando, erro, ok com a brapi', () => {
  assert.equal(describeCandles(candles({ loading: true })).text, 'Candles: carregando…');
  const e = describeCandles(candles({ fail: { error: 'brapi: limite · yfinance: sem candles', tried: [] } }));
  assert.equal(e.level, 'error'); assert.match(e.text, /^Candles sem dados — brapi: limite/);
  const ok = describeCandles(candles({ info: info() }));
  assert.equal(ok.level, 'ok');
  assert.match(ok.text, /^Candles: brapi · até 30\/12 10:25 · buscados 30\/12 10:29$/);
});

test('candles: cache velho é aviso com o motivo da falha', () => {
  const l = describeCandles(candles({ info: info({ stale: true, syncedAt: NOW - 3 * 86400, tried: [{ source: 'brapi', ok: false, error: 'brapi respondeu 429' }] }) }));
  assert.equal(l.level, 'warn');
  assert.match(l.text, /cache da brapi de 27\/12 10:30 · até 30\/12 10:25 — brapi com erro: brapi respondeu 429/);
});

test('candles: yfinance de reserva e candles atrasados', () => {
  const r = describeCandles(candles({ info: info({ source: 'yfinance', tried: [{ source: 'brapi', ok: false, error: 'brapi respondeu 429' }, { source: 'yfinance', ok: true }] }) }));
  assert.equal(r.level, 'warn'); assert.match(r.text, /yfinance \(reserva\).*brapi: brapi respondeu 429/);
  const late = describeCandles(candles({ info: info(), lateLabel: '29/12 18:00' }));
  assert.equal(late.level, 'warn'); assert.match(late.text, /atrasados/);
});

test('candles do Profit: dizem desde quando existem', () => {
  const l = describeCandles(candles({ mode: 'profit', info: info({ source: 'profit', firstLabel: '30/12 10:00', lastLabel: '30/12 10:29' }) }));
  assert.equal(l.level, 'ok');
  assert.match(l.text, /^Candles: Profit · minutos gravados pela ponte desde 30\/12 10:00 · até 30\/12 10:29$/);
});

test('stamp usa o horário de Brasília', () => {
  assert.equal(stamp(Date.parse('2026-12-30T13:05:00Z') / 1000), '30/12 10:05');
});
