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
  const ready: [string, Strategy][] = [['exemplo', EXAMPLE_STRATEGY], ...CATALOG.map((t): [string, Strategy] => [t.key, t.def])];
  const all = [...ready, ...ready.map(([k, d]): [string, Strategy] => [`${k}, stop no fechamento`, { ...d, exit: { ...d.exit, stopAt: 'close' } }])];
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
      assert.deepEqual(got, bt.map((t) => [t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, REASON[t.reason] + (t.reason === 'stop' && def.exit.stopAt ? ', no fechamento' : ''), t.retPct.toFixed(9)]), `${name}, série ${seed}`);
      assert.equal(seen.filter((x) => x === 'sell').length, bt.length);
      total += bt.length; bt.forEach((t) => reasons.add(t.reason));
    }
    assert.ok(total > 0, `${name}: sem operações, o teste não vale`);
  }
  assert.deepEqual([...reasons].sort(), ['alvo', 'sinal contrário', 'stop', 'tempo'], 'as quatro saídas aparecem');
});

test('empates: o ajuste de desdobramento multiplica os preços e não muda nenhuma operação, no teste nem no robô', () => {
  const cents = (x: number) => Math.round(x * 100) / 100, index = market(900, 5), scale = (k: Candle[], f: number, g = (x: number) => x) => k.map((x) => ({ ...x, open: g(x.open * f), high: g(x.high * f), low: g(x.low * f), close: g(x.close * f) }));
  const simple: Strategy = { steps: [{ conds: [{ t: 'above_ma', ma: 'ema', n: 21 }] }], window: 10, exit: { stopPct: 4, targetPct: 8, maxBars: null } };
  for (const def of [simple, EXAMPLE_STRATEGY, ...CATALOG.map((t) => t.def)]) for (const seed of [1, 2, 3, 4]) {
    const c = scale(market(900, seed), 0.2, cents), ops = (k: Candle[]) => paperTrades(k, def, undefined, index).trades.map((t) => [t.entryTime, t.exitTime, t.reason]); // em centavos, uns 8 reais: empates de sobra
    for (const f of [1 / 3, 1 / 1.1, 0.07]) {
      const k = scale(c, f), plan = strategyPlan(k, def, index);
      assert.deepEqual(ops(k), ops(c));
      const robot = advance(initialState(1000, k[0].time), k, k.length, plan.signal.map(Number), { ...cfg, step: 1e-8, costPct: TEST_COST_PCT }, plan).state.trades;
      assert.deepEqual(robot.map((t) => [t.entryTime, t.exitTime, t.reason]), ops(c).filter((t) => t[2] !== 'em aberto').map((t) => [t[0], t[1], REASON[t[2]]]));
    }
  }
});

test('stop no fechamento: no candle em formação o robô só avisa, uma vez, e vende quando ele fecha', () => {
  const def: Strategy = { steps: [{ conds: [{ t: 'bullish' }] }], window: 1, exit: { stopPct: 5, targetPct: 5, maxBars: null, stopAt: 'close' } };
  const day = [c(1, 10, 10), c(2, 10, 11, 11, 9.8), c(3, 11, 10.9, 11.1, 10.8), c(4, 10.9, 10.7, 11.9, 10)]; // no candle 4 passa do alvo e toca no stop (10,45)
  const plan = strategyPlan(day, def), go = (s: ReturnType<typeof initialState>, n: number, closed: number) => advance(s, day.slice(0, n), closed, plan.signal.map(Number), { ...cfg, costPct: 0.2 }, plan);
  const bought = go(initialState(1000, 1), 3, 3).state, live = go(bought, 4, 3), again = go(live.state, 4, 3), end = go(again.state, 4, 4);
  assert.deepEqual(live.events, [{ type: 'touch', stop: 11 * 0.95 }]);
  assert.ok(live.state.position && !live.state.trades.length && !live.state.pending);
  assert.deepEqual([again.events, again.state.position], [[], live.state.position], 'olhar de novo não repete o aviso');
  assert.deepEqual(end.events.map((e) => e.type), ['sell']);
  assert.deepEqual([end.state.trades[0].exitTime, end.state.trades[0].exitPrice, end.state.trades[0].reason], [4, 10.7, 'stop loss, no fechamento']);
  assert.equal(go(bought, 4, 4).state.trades[0].exitPrice, 10.7, 'sem ter visto o candle em formação, dá no mesmo');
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
