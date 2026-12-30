import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, checkDue, equity, holdValue, initialState, robotLabel, stopRobot, type RobotConfig } from './robot';
import { EXAMPLE_STRATEGY, strategyPlan, type Strategy } from './strategy';
import { CATALOG } from './strategy-catalog';
import { paperTrades, rng, TEST_COST_PCT } from './strategy-test';
import type { Candle } from './types';

const c = (i: number, open: number, close = open, high = Math.max(open, close), low = Math.min(open, close)): Candle => ({ time: i, open, close, high, low, volume: 1 });
const cfg: RobotConfig = { capital: 1000, stopPct: null, gainPct: null, step: 1 };
const k = [c(1, 10), c(2, 10), c(3, 10), c(4, 12), c(5, 12), c(6, 11), c(7, 11)];
const sig = [1, 1, 0, -1, 0, 1, 0]; // o sinal do candle 1 é anterior à criação
const run = (upTo = k.length, closed = upTo, from = initialState(1000, 1), over: Partial<RobotConfig> = {}, candles = k) => advance(from, candles.slice(0, upTo), closed, sig, { ...cfg, ...over });

test('compra e vende na abertura seguinte ao sinal, usando o saldo todo e reinvestindo', () => {
  const { state, events } = run();
  const [t] = state.trades;
  assert.deepEqual([t.entryTime, t.entryPrice, t.qty, t.exitTime, t.exitPrice, t.reason], [3, 10, 99, 5, 12, 'sinal de venda']);
  assert.deepEqual(events.map((e) => e.type), ['buy', 'sell', 'buy']); // nada expira: voltou a comprar
  assert.equal(state.position!.entryTime, 7);
  assert.ok(Math.abs(equity(state) - (1000 + t.money)) < 1e-9);
  assert.ok(Math.abs(holdValue(state, 1000) - 1000 * (11 / 10 - 0.001)) < 1e-9);
});
test('avançar aos poucos dá o mesmo resultado, e candle em formação não repete ordem', () => {
  let s = initialState(1000, 1), n = 0;
  for (let upTo = 2; upTo <= k.length; upTo++) {
    for (let again = 0; again < 2; again++) { const r = run(upTo, upTo - 1, s); s = r.state; n += r.events.length; }
  }
  const all = run(k.length, k.length - 1).state;
  assert.equal(n, 3); assert.deepEqual([s.cash, s.position, s.trades], [all.cash, all.position, all.trades]);
});
test('stop loss e stop gain em %, com o loss primeiro e gap na abertura', () => {
  const both = [...k]; both[2] = c(3, 10, 10, 12, 8);
  assert.equal(run(3, 3, undefined, { stopPct: 5, gainPct: 5 }, both).state.trades[0].reason, 'stop loss');
  const gap = [...k]; gap[3] = c(4, 8);
  assert.equal(run(4, 4, undefined, { stopPct: 5 }, gap).state.trades[0].exitPrice, 8);
  assert.equal(run(4, 4, undefined, { gainPct: 10 }).state.trades[0].reason, 'stop gain');
});
test('parar vende pelo último preço; saldo pequeno não compra', () => {
  const s = stopRobot(run(3).state, 9);
  assert.equal(s.position, null); assert.equal(s.trades[0].reason, 'robô parado');
  assert.equal(run(3, 3, initialState(5, 1)).events.length, 0);
});

test('na B3 consulta uma vez por candle, depois da folga; do diário para cima, de hora em hora', () => {
  const t = 900 * 1000; // virada de um candle de 15 min
  assert.equal(checkDue(undefined, '15m', t), true);
  assert.equal(checkDue(t + 100, '15m', t + 800), false);
  assert.equal(checkDue(t + 100, '15m', t + 900 + 60), false); // ainda na folga
  assert.equal(checkDue(t + 100, '15m', t + 900 + 100), true);
  const h = 3600 * 500;
  assert.equal(checkDue(h + 100, '1d', h + 3000), false);
  assert.equal(checkDue(h + 100, '1d', h + 3700), true);
  // um pregão de 9 h com o worker rodando a cada minuto
  let last: number | undefined, n = 0;
  for (let s = t; s < t + 9 * 3600; s += 60) if (checkDue(last, '15m', s)) { last = s; n++; }
  assert.ok(n >= 36 && n <= 37, String(n));
});

/** Preços sorteados com volatilidade que muda e dias de choque com volume: todas as estratégias do catálogo operam. */
function market(n: number, seed: number): Candle[] {
  const r = rng(seed); let p = 40;
  return Array.from({ length: n }, (_, i) => {
    const vol = 0.012 + 0.011 * Math.sin(i / 37), shock = r() < 0.03 ? (r() < 0.6 ? 0.06 : -0.06) : 0;
    const open = p * (1 + (r() - 0.5) * vol * 0.6), close = open * (1 + 0.0006 + shock + (r() - 0.5) * vol * 2.2);
    const high = Math.max(open, close) * (1 + r() * vol * 0.4), low = Math.min(open, close) * (1 - r() * vol * 0.4);
    p = close;
    return { time: 1_600_000_200 + i * 86400, open, high, low, close, volume: Math.floor(1000 * (1 + r()) * (shock ? 6 : 1)) };
  });
}
const REASON: Record<string, string> = { stop: 'stop loss', alvo: 'stop gain', tempo: 'prazo', 'sinal contrário': 'sinal de venda' };

test('robô de estratégia faz as mesmas operações do teste no histórico, avançando aos poucos', () => {
  const all: [string, Strategy][] = [['exemplo', EXAMPLE_STRATEGY], ...CATALOG.map((t): [string, Strategy] => [t.key, t.def])];
  const index = market(900, 5);
  const reasons = new Set<string>();
  for (const [name, def] of all) {
    let total = 0;
    for (const seed of [1, 2, 3, 4]) {
      const c = market(900, seed), bt = paperTrades(c, def, undefined, index).trades.filter((t) => !t.open);
      let s = initialState(1000, c[0].time);
      const seen: string[] = [];
      for (let upTo = 2; upTo <= c.length; upTo += upTo < 895 ? 13 : 1) {
        // o último candle ainda está em formação; olhar duas vezes não pode repetir nada
        const part = c.slice(0, upTo), plan = strategyPlan(part, def, index);
        for (let again = 0; again < 2; again++) {
          const r = advance(s, part, upTo - 1, plan.signal.map(Number), { ...cfg, step: 1e-8, costPct: TEST_COST_PCT }, plan);
          s = r.state; seen.push(...r.events.map((e) => e.type));
        }
      }
      const got = s.trades.map((t) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.reason, t.pct.toFixed(9)]);
      assert.deepEqual(got, bt.map((t) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, REASON[t.reason], t.retPct.toFixed(9)]), `${name}, série ${seed}`);
      assert.equal(seen.filter((x) => x === 'sell').length, bt.length);
      total += bt.length; bt.forEach((t) => reasons.add(t.reason));
    }
    assert.ok(total > 0, `${name}: sem operações, o teste não vale`);
  }
  assert.deepEqual([...reasons].sort(), ['alvo', 'sinal contrário', 'stop', 'tempo'], 'as quatro saídas aparecem');
});

test('robô de estratégia: guarda stop e alvo da compra, conta o prazo e não compra acima do alvo', () => {
  const def: Strategy = { steps: [{ conds: [{ t: 'bullish' }] }], window: 1, exit: { stopPct: null, targetPct: null, maxBars: 2, stop: { t: 'setup' }, target: { t: 'r', k: 2 } } };
  const day = [c(1, 10, 10), c(2, 10, 11, 11, 9), c(3, 11, 10.8, 11.2, 10.5), c(4, 10.8, 10.7, 10.9, 10.6), c(5, 10.6)];
  const plan = strategyPlan(day, def), go = (n: number, closed = n) => advance(initialState(1000, 1), day.slice(0, n), closed, plan.signal.map(Number), { ...cfg, costPct: 0.2 }, plan);
  const { state, events } = go(3, 2);
  assert.deepEqual(state.position, { entryTime: 3, entryPrice: 11, qty: 90, stop: 9, target: 15, bars: 0 });
  assert.deepEqual(events, [{ type: 'buy', price: 11, qty: 90, stop: 9, target: 15 }]);
  assert.equal(go(4).state.pending, 'time');
  const end = go(5).state;
  assert.deepEqual([end.trades[0].exitTime, end.trades[0].exitPrice, end.trades[0].reason], [5, 10.6, 'prazo']);
  assert.ok(!('stop' in end.trades[0]) && Math.abs(end.trades[0].pct - ((10.6 / 11 - 1) * 100 - 0.2)) < 1e-9);
  const high: Strategy = { ...def, exit: { stopPct: null, targetPct: null, maxBars: 5, target: { t: 'high', n: 1 } } }, p2 = strategyPlan(day, high);
  assert.equal(advance(initialState(1000, 1), day.slice(0, 3), 3, p2.signal.map(Number), cfg, p2).events.length, 0, 'abriu na máxima anterior: não compra');
  assert.equal(robotLabel({ indicator: 'macd', strategyName: null }), 'MACD 12/26/9'); assert.equal(robotLabel({ indicator: null, strategyName: 'Mola' }), 'Mola');
});
