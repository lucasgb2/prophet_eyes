import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateMinutes, isFresh, judgeProfit, minuteOf, parseSnaps, quoteTime, toMinutes, MAX_SNAPS, type Minute } from './rtd';

const at = (s: string) => Date.parse(`${s}-03:00`) / 1000; // horário de Brasília
const good = { symbol: 'petr4', last: 42.16, open: 41.77, high: 42.38, low: 41.76, prevClose: 41.63, qty: 1000, fin: 42000, trades: 10, hor: '17:32:58' };

test('aceita uma cotação válida e normaliza o código', () => {
  const { snaps, rejected } = parseSnaps({ quotes: [good] });
  assert.equal(rejected, 0);
  assert.equal(snaps[0].symbol, 'PETR4');
  assert.equal(snaps[0].last, 42.16);
  assert.equal(snaps[0].hor, '17:32:58');
});

test('descarta preço inválido, código inválido e salto absurdo', () => {
  const bad = [
    { ...good, last: 0 }, { ...good, last: -1 }, { ...good, last: '42' }, { ...good, last: NaN },
    { ...good, symbol: 'PETR4; DROP' }, { ...good, symbol: '' },
    { ...good, last: 90 },            // +116% sobre o fechamento anterior
    null, 'x',
  ];
  const { snaps, rejected } = parseSnaps({ quotes: [...bad, good] });
  assert.equal(snaps.length, 1);
  assert.equal(rejected, bad.length);
});

test('campos opcionais inválidos viram null, a cotação continua', () => {
  const { snaps } = parseSnaps({ quotes: [{ symbol: 'VALE3', last: 60, qty: -5, fin: 'a', hor: '25h' }] });
  assert.deepEqual([snaps[0].qty, snaps[0].fin, snaps[0].hor, snaps[0].prevClose], [null, null, null, null]);
});

test('corpo malformado ou grande demais dá erro', () => {
  assert.throws(() => parseSnaps({}), /quotes/);
  assert.throws(() => parseSnaps(null), /quotes/);
  assert.throws(() => parseSnaps({ quotes: Array(MAX_SNAPS + 1).fill(good) }), /máximo/);
  assert.deepEqual(parseSnaps({ quotes: [] }), { snaps: [], rejected: 0 });
});

test('horário da cotação: hora do negócio no dia de Brasília', () => {
  assert.equal(quoteTime('17:32:58', at('2026-12-29T17:33:01')), at('2026-12-29T17:32:58'));
  assert.equal(quoteTime(null, at('2026-12-29T17:33:01')), null);
});

test('horário da cotação: virada do dia e relógio estranho', () => {
  // 00:00:03 em Brasília, com o último negócio às 23:59:58 do dia anterior (não do dia seguinte)
  assert.equal(quoteTime('23:59:58', at('2026-12-30T00:00:03')), at('2026-12-29T23:59:58'));
  // pré-abertura: o Profit ainda mostra o último negócio de ontem, que não é "agora"
  assert.equal(quoteTime('17:59:00', at('2026-12-30T09:30:00')), null);
});

test('cotação fresca: chegou há pouco e, com o pregão aberto, o negócio é recente', () => {
  const t = at('2026-12-29T12:00:00');
  assert.equal(isFresh(t, t - 2, t + 10, true), true);
  assert.equal(isFresh(t, t - 2, t + 31, true), false);  // a ponte parou de enviar
  assert.equal(isFresh(t, t - 2, t - 60, true), false);  // chegou "do futuro": relógio errado, não confia
  assert.equal(isFresh(t, t - 600, t + 10, true), false); // pregão aberto e último negócio velho: Profit sem conexão
  assert.equal(isFresh(t, null, t + 10, true), false);
  assert.equal(isFresh(t, t - 3600, t + 10, false), true); // fechado: o último preço conhecido serve
});

test('minuto: arredonda para baixo', () => {
  assert.equal(minuteOf(at('2026-12-29T10:00:59')), at('2026-12-29T10:00:00'));
});

test('candles de 1 minuto: volume é a diferença dos acumulados do dia', () => {
  const t0 = at('2026-12-29T10:00:00');
  const row = (m: number, c: number, qty: number | null, fin: number | null, trades: number | null) =>
    ({ time: t0 + m * 60, open: c, high: c, low: c, close: c, qty, fin, trades });
  const out = toMinutes([row(0, 40, 100, 4000, 3), row(1, 41, 250, 10150, 8), row(2, 41, null, null, null), row(3, 42, 400, 16000, 12)]);
  assert.deepEqual(out.map((m) => m.volume), [100, 150, 0, 150]); // minuto sem acumulado: 0, e o aumento aparece no seguinte
  assert.deepEqual(out.map((m) => m.trades), [3, 5, 0, 4]);
});

test('candles de 1 minuto: dia novo recomeça do zero e acumulado que cai vale 0', () => {
  const rows = [
    { time: at('2026-12-29T17:59:00'), open: 1, high: 1, low: 1, close: 1, qty: 900, fin: 900, trades: 9 },
    { time: at('2026-12-30T10:00:00'), open: 1, high: 1, low: 1, close: 1, qty: 50, fin: 50, trades: 1 },
    { time: at('2026-12-30T10:01:00'), open: 1, high: 1, low: 1, close: 1, qty: 20, fin: 20, trades: 1 }, // dado ruim: caiu
    { time: at('2026-12-30T10:02:00'), open: 1, high: 1, low: 1, close: 1, qty: 80, fin: 80, trades: 2 }, // voltou ao normal
  ];
  assert.deepEqual(toMinutes(rows).map((m) => m.volume), [900, 50, 0, 30]);
});

test('judgeProfit: cotação nova vale; sem linha, velha ou do futuro não', () => {
  const now = at('2026-12-30T10:30:00');
  assert.deepEqual(judgeProfit({ receivedS: now - 3, tradeS: now - 10 }, now, true), { ok: true, note: null });
  const none = judgeProfit(undefined, now, true);
  assert.equal(none.ok, false);
  assert.match((none as { reason: string }).reason, /nunca enviou/);
  const old = judgeProfit({ receivedS: now - 120, tradeS: now - 130 }, now, true);
  assert.equal(old.ok, false);
  assert.match((old as { reason: string }).reason, /parou de enviar.*2 min/);
  assert.equal(judgeProfit({ receivedS: now + 60, tradeS: now }, now, true).ok, false);
});

test('judgeProfit: pregão aberto sem negócio recente: recusa no automático, avisa no "Só Profit"', () => {
  const now = at('2026-12-30T10:30:00');
  const row = { receivedS: now - 2, tradeS: now - 600 };
  const strict = judgeProfit(row, now, true);
  assert.equal(strict.ok, false);
  assert.match((strict as { reason: string }).reason, /sem negócio há 10 min/);
  const lenient = judgeProfit(row, now, true, true);
  assert.equal(lenient.ok, true);
  assert.match((lenient as { note: string }).note, /sem negócio há 10 min/);
  assert.equal(judgeProfit({ receivedS: now - 2, tradeS: null }, now, true, true).ok, true);
  // pregão fechado: o último negócio pode ser velho
  assert.deepEqual(judgeProfit(row, now, false), { ok: true, note: null });
});

test('judgeProfit concorda com isFresh no modo estrito', () => {
  const now = at('2026-12-30T10:30:00');
  for (const received of [now - 1, now - 29, now - 31, now - 500, now + 3, now + 30])
    for (const trade of [null, now - 5, now - 299, now - 301])
      for (const open of [true, false])
        assert.equal(judgeProfit({ receivedS: received, tradeS: trade }, now, open).ok, isFresh(received, trade, now, open), `${received - now}/${trade == null ? 'null' : trade - now}/${open}`);
});

const min = (hhmm: string, o: number, h: number, l: number, c: number, volume: number, day = '2026-12-30'): Minute =>
  ({ time: at(`${day}T${hhmm}:00`), open: o, high: h, low: l, close: c, volume, financial: 0, trades: 0 });

test('aggregateMinutes: 5 min alinhado ao relógio, máxima/mínima/fechamento/volume', () => {
  const out = aggregateMinutes([
    min('10:00', 40, 41, 39.5, 40.5, 1000), min('10:01', 40.5, 42, 40, 41, 200), min('10:04', 41, 41.2, 40.8, 41.1, 300),
    min('10:05', 41.1, 41.3, 41, 41.2, 50), min('10:07', 41.2, 41.5, 41.1, 41.4, 70),
  ], '5m');
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { time: at('2026-12-30T10:00:00'), open: 40, high: 42, low: 39.5, close: 41.1, volume: 1500 });
  assert.deepEqual(out[1], { time: at('2026-12-30T10:05:00'), open: 41.1, high: 41.5, low: 41, close: 41.4, volume: 120 });
});

test('aggregateMinutes: 60 min começa em hora cheia e 1 min devolve o mesmo candle', () => {
  const m = [min('10:02', 1, 2, 0.5, 1.5, 10), min('10:59', 1.5, 3, 1, 2, 5), min('11:00', 2, 2, 2, 2, 7)];
  const hourly = aggregateMinutes(m, '60m');
  assert.deepEqual(hourly.map((c) => [c.time, c.high, c.volume]), [[at('2026-12-30T10:00:00'), 3, 15], [at('2026-12-30T11:00:00'), 2, 7]]);
  assert.deepEqual(aggregateMinutes(m, '1m').map((c) => c.time), m.map((x) => x.time));
});

test('aggregateMinutes: ponte que entrou depois da abertura não infla o volume do primeiro minuto', () => {
  const late = aggregateMinutes([min('14:00', 1, 1, 1, 1, 9_000_000), min('14:01', 1, 1, 1, 1, 100)], '1m');
  assert.deepEqual(late.map((c) => c.volume), [0, 100]);
  const opening = aggregateMinutes([min('10:00', 1, 1, 1, 1, 800_000), min('10:01', 1, 1, 1, 1, 100)], '1m');
  assert.deepEqual(opening.map((c) => c.volume), [800_000, 100]);
  // cada dia é avaliado separadamente
  const two = aggregateMinutes([min('10:00', 1, 1, 1, 1, 50, '2026-12-29'), min('15:00', 1, 1, 1, 1, 7_000_000, '2026-12-30')], '1m');
  assert.deepEqual(two.map((c) => c.volume), [50, 0]);
});

test('aggregateMinutes: timeframe sem minutos no Profit é recusado', () => {
  for (const tf of ['1d', '1wk', '1mo'] as const) assert.throws(() => aggregateMinutes([], tf), /só tem candles de minuto/);
});
