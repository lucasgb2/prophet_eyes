import test from 'node:test';
import assert from 'node:assert/strict';
import { operations } from './robot-chart';
import { initialState } from './robot';

const times = [100, 200, 300, 400];
const trade = (entryTime: number, exitTime: number) => ({ entryTime, entryPrice: 10, qty: 1, exitTime, exitPrice: 11, reason: 'x', money: 1, pct: 10 });

test('cada ponta cai no seu candle, e a venda feita ao parar vai para o candle em andamento', () => {
  const ops = operations({ state: { ...initialState(100, 0), trades: [trade(200, 300), trade(300, 450)] } }, times);
  assert.deepEqual(ops.map((o) => [o.entry.time, o.exit.time, o.open]), [[200, 300, false], [300, 400, false]]);
});

test('operação em aberto vai até o último candle e preço; anterior aos candles fica de fora', () => {
  const state = { ...initialState(100, 0), trades: [trade(50, 200)], position: { entryTime: 300, entryPrice: 10, qty: 1 }, lastPrice: 9 };
  const ops = operations({ state }, times);
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].exit, { time: 400, price: 9 });
  assert.equal(ops[0].open, true);
  assert.ok(Math.abs(ops[0].pct! + 10) < 1e-9);
  assert.deepEqual(operations({ state }, []), []);
});
