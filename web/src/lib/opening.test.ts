import test from 'node:test';
import assert from 'node:assert/strict';
import { openingStudy } from './opening';

const at = (day: string, i: number) => Date.parse(`${day}T10:00:00-03:00`) / 1000 + i * 300;
const bar = (day: string, i: number, open: number, close: number) => ({ time: at(day, i), open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 0 });
const day = (d: string, prices: number[]) => prices.slice(1).map((c, i) => bar(d, i, prices[i], c));
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('compra, venda e seguir o primeiro candle, sem o dia de hoje nem dias curtos', () => {
  const candles = [
    ...day('2026-11-23', [100, 101, 102, 103]), // sobe
    ...day('2026-11-24', [100, 99, 98, 97]),    // cai
    ...day('2026-11-25', [100, 101]),           // curto: fora
    ...day('2026-11-26', [100, 105, 110, 120]), // “hoje”: fora
  ];
  const r = openingStudy(candles, 3, 0.001, at('2026-11-26', 20))!;
  assert.deepEqual([r.days, r.from, r.to, r.skipped], [2, '2026-11-23', '2026-11-24', 1]);
  near(r.buy!.gross, 0); near(r.buy!.mean, -0.001); near(r.sell!.mean, -0.001);
  near(r.buy!.winRate, 0.5);
  near(r.follow!.gross, (103 / 101 - 1 - (97 / 99 - 1)) / 2);
  near(r.openingMove, 0.03);
});

test('dia que não começa às 10h fica de fora', () => {
  assert.equal(openingStudy(day('2026-11-23', [100, 101, 102, 103]).slice(1), 2, 0.001), null);
});

test('dia com buraco nos primeiros candles fica de fora quando se informa a duração do candle', () => {
  const full = day('2026-11-23', [100, 101, 102, 103]);
  const hole = day('2026-11-24', [100, 99, 98, 97, 96]).filter((_, i) => i !== 1); // 4 candles, falta o 2º: sobram 3, mas com buraco
  const all = [...full, ...hole, ...day('2026-11-25', [100, 100.5, 101, 101.5]), ...day('2026-11-26', [1, 2, 3, 4])];
  const now = at('2026-11-26', 20);
  assert.equal(openingStudy(all, 3, 0, now)!.days, 3);          // sem a duração, o buraco passa sem ninguém ver
  const r = openingStudy(all, 3, 0, now, 300)!;
  assert.deepEqual([r.days, r.skipped, r.to], [2, 1, '2026-11-25']);
  assert.equal(openingStudy(day('2026-11-23', [100, 101, 102, 103]), 3, 0, now, 300)!.days, 1);
});

test('sem dias completos não há resultado', () => {
  assert.equal(openingStudy(day('2026-11-23', [100, 101]), 6, 0.001), null);
});
