import test from 'node:test';
import assert from 'node:assert/strict';
import { badMessage, checkCandles, checkDay, checkProfitDay, checkRecording, compareCandles, quantile, worst } from './data-check';
import type { Minute } from './rtd';
import type { Candle } from './types';

const at = (s: string) => Date.parse(`${s}-03:00`) / 1000;
const D = '2026-12-30';
const min = (hhmm: string, p: number, volume = 100, extra: Partial<Minute> = {}): Minute => ({ time: at(`${D}T${hhmm}:00`), open: p, high: p, low: p, close: p, volume, financial: 0, trades: 0, ...extra });
/** Pregão sintético de 10:00 a 17:59, um candle por minuto. */
const session = (from = 600, to = 1079): Minute[] => Array.from({ length: to - from + 1 }, (_, i) => {
  const m = from + i, hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
  return min(`${hh}:${mm}`, 40 + (i % 10) * 0.01, 100);
});
const cdl = (hhmm: string, o: number, h: number, l: number, c: number, volume: number): Candle => ({ time: at(`${D}T${hhmm}:00`), open: o, high: h, low: l, close: c, volume });

test('worst: o pior vence e "sem dados" não conta', () => {
  assert.equal(worst(['ok', 'atencao', 'ok']), 'atencao');
  assert.equal(worst(['ok', 'ruim', 'atencao']), 'ruim');
  assert.equal(worst(['sem_dados', 'ok']), 'ok');
  assert.equal(worst(['sem_dados', 'sem_dados']), 'sem_dados');
  assert.equal(worst([]), 'sem_dados');
});

test('quantile', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([0, 10], 0.95), 9.5);
  assert.ok(Number.isNaN(quantile([], 0.5)));
});

test('gravação: pregão inteiro, começo tardio, fim cedo e nada', () => {
  assert.equal(checkRecording(session()).verdict, 'ok');
  assert.equal(checkRecording(session(605, 1070)).verdict, 'ok');       // 10:05 e 17:50: nos limites
  assert.equal(checkRecording(session(606, 1079)).verdict, 'atencao');  // 10:06
  assert.equal(checkRecording(session(600, 1069)).verdict, 'atencao');  // acaba 17:49
  assert.equal(checkRecording(session(660, 1079)).verdict, 'atencao');  // 11:00
  assert.equal(checkRecording(session(661, 1079)).verdict, 'ruim');     // 11:01
  assert.equal(checkRecording(session(600, 1019)).verdict, 'ruim');     // acaba 16:59
  const none = checkRecording([]);
  assert.equal(none.verdict, 'sem_dados'); assert.match(none.detail, /nenhum minuto gravado/);
  const gap = checkRecording([min('10:00', 40), min('10:03', 40), ...session(604, 1079)]);
  assert.equal(gap.metrics.longestGapMin, 2); assert.equal(gap.metrics.first, '10:00'); assert.equal(gap.metrics.last, '17:59');
});

// minutos com volume acumulado conhecido: soma = 47_900 (100 × 479 minutos) + o 1º minuto (100) = 48_000
const daySnap = (o: Partial<{ open: number; high: number; low: number; close: number; qty: number }> = {}) => ({ open: 40, high: 40.09, low: 40, close: 40.09, qty: 48_000, ...o });

test('minutos × dia do Profit: tudo igual é ok', () => {
  const mins = session();
  const c = checkProfitDay(mins, daySnap({ close: mins[mins.length - 1].close, open: mins[0].open }));
  assert.equal(c.verdict, 'ok'); assert.equal(c.metrics.volume, 0);
});

test('minutos × dia do Profit: limites de preço (0,05% e 0,20%) e de volume (2% e 10%)', () => {
  const mins = session();
  const last = mins[mins.length - 1].close, open = mins[0].open;
  const base = { open, close: last, high: 40.09, low: 40 };
  assert.equal(checkProfitDay(mins, daySnap({ ...base, high: 40.09 * 1.0004 })).verdict, 'ok');
  assert.equal(checkProfitDay(mins, daySnap({ ...base, high: 40.09 * 1.0015 })).verdict, 'atencao');
  assert.equal(checkProfitDay(mins, daySnap({ ...base, high: 40.09 * 1.0030 })).verdict, 'ruim');
  assert.equal(checkProfitDay(mins, daySnap({ ...base, qty: 48_000 * 1.015 })).verdict, 'ok');
  assert.equal(checkProfitDay(mins, daySnap({ ...base, qty: 48_000 * 1.05 })).verdict, 'atencao');
  assert.equal(checkProfitDay(mins, daySnap({ ...base, qty: 48_000 * 1.2 })).verdict, 'ruim');
});

test('minutos × dia do Profit: ponte que entrou tarde não confere a abertura e o volume denuncia', () => {
  const late = session(840, 1079); // 14:00 em diante
  const c = checkProfitDay(late, { open: 41, high: 40.09, low: 40, close: late[late.length - 1].close, qty: 48_000 });
  assert.equal(c.metrics.open, null); assert.match(c.detail, /abertura não conferida/);
  assert.equal(c.verdict, 'ruim'); // o volume antes das 14h não existe
});

test('candles de 5 min × fonte: igual é ok, e o resultado é o pior item', () => {
  const ref: Candle[] = [], mine: Candle[] = [];
  for (let i = 0; i < 40; i++) {
    const hhmm = `${String(10 + Math.floor((i * 5) / 60)).padStart(2, '0')}:${String((i * 5) % 60).padStart(2, '0')}`;
    ref.push(cdl(hhmm, 40, 40.1, 39.9, 40.05, 1000)); mine.push(cdl(hhmm, 40, 40.1, 39.9, 40.05, 1000));
  }
  assert.equal(checkCandles('yf_5m', compareCandles(mine, ref)).verdict, 'ok');
  // fechamento 0,06% acima em todos: passa de ok (0,02%) e fica em atenção
  assert.equal(checkCandles('yf_5m', compareCandles(mine.map((c) => ({ ...c, close: c.close * 1.0006 })), ref)).verdict, 'atencao');
  assert.equal(checkCandles('yf_5m', compareCandles(mine.map((c) => ({ ...c, close: c.close * 1.01 })), ref)).verdict, 'ruim');
  // o Profit sem 10 dos 40 candles: cobertura 75% = ruim
  assert.equal(checkCandles('yf_5m', compareCandles(mine.slice(0, 30), ref)).verdict, 'ruim');
  assert.equal(checkCandles('yf_5m', compareCandles(mine.slice(0, 37), ref)).verdict, 'atencao'); // 92,5%: abaixo de 95%
  assert.equal(checkCandles('yf_5m', compareCandles(mine.slice(0, 38), ref)).verdict, 'ok');       // 95%: no limite
});

test('candles de 5 min × fonte: cobertura e volume', () => {
  const refc: Candle[] = Array.from({ length: 20 }, (_, i) => ({ time: at(`${D}T10:00:00`) + i * 300, open: 40, high: 40, low: 40, close: 40, volume: 1000 }));
  const mine = (v: number): Candle[] => refc.map((c) => ({ ...c, volume: v }));
  assert.equal(checkCandles('brapi_5m', compareCandles(mine(1000), refc)).verdict, 'ok');
  assert.equal(checkCandles('brapi_5m', compareCandles(mine(900), refc)).verdict, 'atencao');   // ×0,90
  assert.equal(checkCandles('brapi_5m', compareCandles(mine(700), refc)).verdict, 'ruim');      // ×0,70
  assert.equal(checkCandles('brapi_5m', compareCandles(mine(1040), refc)).verdict, 'atencao');  // ×1,04
  const noVol = checkCandles('brapi_5m', compareCandles(mine(0), refc));
  assert.equal(noVol.verdict, 'ok'); assert.equal(noVol.metrics.volRatio, null); // sem volume dos dois lados não pesa
});

test('candles de 5 min × fonte: poucos candles em comum é "sem dados"', () => {
  const ref: Candle[] = Array.from({ length: 30 }, (_, i) => ({ time: at(`${D}T10:00:00`) + i * 300, open: 40, high: 40, low: 40, close: 40, volume: 1 }));
  const c = checkCandles('yf_5m', compareCandles(ref.slice(0, 9), ref));
  assert.equal(c.verdict, 'sem_dados'); assert.match(c.detail, /só 9 candle\(s\) em comum/);
  assert.equal(compareCandles([], ref).coverage, 0);
  assert.equal(compareCandles(ref, []).coverage, 0);
});

test('dia do Profit × candle diário da fonte', () => {
  const p = { open: 41.77, high: 42.38, low: 41.76, close: 42.11, qty: 48_425_000 };
  const ref = cdl('00:00', 41.77, 42.38, 41.76, 42.11, 48_425_000);
  assert.equal(checkDay('yf_dia', p, ref).verdict, 'ok');
  assert.equal(checkDay('yf_dia', p, { ...ref, close: 42.13 }).verdict, 'ok');        // 0,047%
  assert.equal(checkDay('yf_dia', p, { ...ref, close: 42.16 }).verdict, 'atencao');   // 0,12%
  assert.equal(checkDay('yf_dia', p, { ...ref, close: 42.30 }).verdict, 'ruim');      // 0,45%
  assert.equal(checkDay('yf_dia', p, { ...ref, volume: 48_425_000 * 1.05 }).verdict, 'atencao');
  const noVol = checkDay('brapi_dia', p, { ...ref, volume: 0 });
  assert.equal(noVol.verdict, 'ok'); assert.match(noVol.detail, /a fonte não informa/);
});

test('aviso do Telegram: só o que deu ruim, na ordem das conferências, e cabe no limite', () => {
  const msg = badMessage([{ day: '2026-12-30', symbol: 'PETR4', checks: [
    { kind: 'yf_5m', detail: 'fechamento 0,40% de diferença' }, { kind: 'gravacao', detail: 'começou às 14:00' }] }]);
  assert.match(msg, /^⚠️ Dados do Profit com problema/);
  assert.match(msg, /30\/12\/2026 · PETR4\n• Gravação do pregão: começou às 14:00\n• Candles de 5 min × yfinance: fechamento 0,40%/);
  assert.match(msg, /fora dos estudos/);
  const many = Array.from({ length: 80 }, (_, i) => ({ day: '2026-12-30', symbol: `PAPEL${i}`, checks: [{ kind: 'gravacao', detail: 'x'.repeat(400) }] }));
  const big = badMessage(many);
  assert.ok(big.length <= 4096, `${big.length}`);
  assert.match(big, /\(e mais \d+ dia\/papel/);
  assert.match(big, /fora dos estudos/);
});
