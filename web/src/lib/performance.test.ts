import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cdiBetween, compare, drawdown, groupBySetup, indexBetween, rOf, stats, type Closed, type Series } from './performance';

const at = (day: string) => Date.parse(`${day}T12:00:00-03:00`) / 1000;
const trade = (over: Partial<Closed>): Closed => ({
  symbol: 'PETR4', setup: null, qty: 100, entryTime: at('2026-11-02'), entryPrice: 10, exitTime: at('2026-11-05'), exitPrice: 11,
  initialStop: 9, stopLate: false, stopWidened: false, ...over,
});
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('R: sair no stop é exatamente -1, com o custo', () => {
  near(rOf(trade({ exitPrice: 9 }))!, -1);
  near(rOf(trade({ exitPrice: 11 }))!, 99 / 101);
});

test('R: sem stop abaixo da compra não há como medir', () => {
  assert.equal(rOf(trade({ initialStop: null })), null);
  assert.equal(rOf(trade({ initialStop: 10.5 })), null);
});

test('maior queda parte de zero', () => {
  assert.equal(drawdown([-2, 5, -1, -3, 4]), 4);
  assert.equal(drawdown([1, 2]), 0);
});

test('totais, disciplina e grupos por tipo de entrada', () => {
  const list = [
    trade({ exitPrice: 8, exitTime: at('2026-11-04'), stopWidened: true, setup: 'reversão' }),
    trade({ exitPrice: 12, setup: 'rompimento' }),
    trade({ exitPrice: 11, initialStop: null }),
  ];
  const s = stats(list);
  assert.equal(s.n, 3); assert.equal(s.wins, 2); assert.equal(s.nR, 2);
  assert.equal(s.widened, 1); assert.equal(s.withoutStop, 1); assert.equal(s.beyondPlan, 1);
  near(s.money, -201 + 199 + 99);
  near(s.maxDrawdown, 201); // a perda saiu primeiro
  assert.deepEqual(groupBySetup(list).map((g) => g.setup).sort(), ['reversão', 'rompimento', 'sem tipo']);
});

const cdi: Series = [['2026-11-02', 1], ['2026-11-03', 1], ['2026-11-04', 1], ['2026-11-05', 1]];
const ibov: Series = [['2026-10-30', 100], ['2026-11-03', 105], ['2026-11-05', 110]];

test('CDI do dia da compra até a véspera da venda', () => {
  near(cdiBetween(cdi, '2026-11-02', '2026-11-05')!, 1.01 ** 3 - 1);
  assert.equal(cdiBetween(cdi, '2026-11-03', '2026-11-03'), 0);
  assert.equal(cdiBetween(cdi, '2026-10-01', '2026-11-05'), null);
  assert.equal(cdiBetween(cdi, '2026-11-02', '2026-11-20'), null);
});

test('índice usa o último fechamento até o dia', () => {
  near(indexBetween(ibov, '2026-11-02', '2026-11-05')!, 0.1);
  assert.equal(indexBetween(ibov, '2026-10-01', '2026-11-05'), null);
});

test('comparação: o mesmo dinheiro nos mesmos dias, só onde há dados', () => {
  const c = compare([trade({}), trade({ entryTime: at('2025-01-02'), exitTime: at('2025-01-10') })], cdi, ibov);
  assert.equal(c.n, 1);
  near(c.yours, 99); near(c.ibov, 100); near(c.cdi, 1000 * (1.01 ** 3 - 1));
});
