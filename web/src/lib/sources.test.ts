import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDLE_ORDER, QUOTE_ORDER, MODES, agoLabel, buildStatuses, errText, parseMode, sourceState, summarize } from './sources';

test('parseMode: o que não é conhecido vira automático', () => {
  assert.equal(parseMode('profit'), 'profit');
  assert.equal(parseMode('api'), 'api');
  for (const v of [null, undefined, '', 'auto', 'PROFIT', 'yfinance', 'x; drop']) assert.equal(parseMode(v as string | null), 'auto');
});

test('ordem das fontes respeita o modo', () => {
  assert.deepEqual(QUOTE_ORDER.profit, ['profit']);
  assert.deepEqual(CANDLE_ORDER.profit, ['profit']);
  for (const order of [QUOTE_ORDER.api, CANDLE_ORDER.api]) assert.ok(!order.includes('profit'), 'só APIs não pode usar o Profit');
  assert.equal(QUOTE_ORDER.auto[0], 'profit'); // o Profit é a primeira escolha do preço
  assert.equal(CANDLE_ORDER.auto[0], 'brapi'); // o histórico vem da brapi
  assert.deepEqual(MODES.map((m) => m.id), ['auto', 'profit', 'api']);
});

test('summarize lista só as fontes que falharam, com o motivo', () => {
  assert.equal(summarize([{ source: 'profit', ok: false, error: 'ponte parada' }, { source: 'yfinance', ok: false, error: 'sem resposta no prazo' }]),
    'Profit: ponte parada · yfinance: sem resposta no prazo');
  assert.equal(summarize([{ source: 'profit', ok: false, error: 'x' }, { source: 'yfinance', ok: true }]), 'Profit: x');
  assert.equal(summarize([]), 'sem dados');
});

test('errText: prazo, código de rede e tamanho', () => {
  assert.equal(errText(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'sem resposta no prazo');
  assert.equal(errText(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), 'fetch failed (ECONNREFUSED)');
  assert.equal(errText(new Error('a\n  b')), 'a b');
  assert.equal(errText('texto'), 'texto');
  assert.ok(errText(new Error('x'.repeat(500))).length <= 180);
});

test('agoLabel', () => {
  assert.deepEqual([0, 5, 89, 120, 3600, 7200, 86400 * 3].map(agoLabel), ['0 s', '5 s', '89 s', '2 min', '60 min', '2 h', '3 d']);
  assert.equal(agoLabel(-4), '0 s');
});

test('sourceState: erro mais recente que o acerto é erro; acerto antigo é "sem uso"', () => {
  const now = 10_000;
  assert.equal(sourceState(null, null, now), 'idle');
  assert.equal(sourceState(now - 5, null, now), 'ok');
  assert.equal(sourceState(now - 5, now - 60, now), 'ok');
  assert.equal(sourceState(now - 60, now - 5, now), 'error');
  assert.equal(sourceState(null, now - 5, now), 'error');
  assert.equal(sourceState(now - 5000, null, now), 'idle');
  assert.equal(sourceState(now - 5000, now - 4000, now), 'error'); // erro continua sendo o último que se viu
});

test('buildStatuses: ponte enviando, parada e nunca vista', () => {
  const now = 1_800_000_000;
  const on = buildStatuses({ connected: true, seenAgoS: 3, symbols: [{ symbol: 'PETR4', tradeAt: now - 10 }, { symbol: 'VALE3', tradeAt: now - 50 }] }, {}, now);
  assert.equal(on[0].state, 'ok');
  assert.match(on[0].detail, /ponte enviando · 2 papel\(is\) · último negócio PETR4/);
  assert.deepEqual(on.map((s) => s.id), ['profit', 'yfinance', 'brapi']);
  assert.ok(on.slice(1).every((s) => s.state === 'idle'));
  const off = buildStatuses({ connected: false, seenAgoS: 400, symbols: [] }, {}, now);
  assert.equal(off[0].state, 'error');
  assert.match(off[0].detail, /parada: última cotação há 7 min/);
  assert.equal(buildStatuses({ connected: false, seenAgoS: null, symbols: [] }, {}, now)[0].state, 'idle');
});

test('buildStatuses: diz quais papéis sincronizam, quais o Profit recusou e quando ele está fechado', () => {
  const now = 1_800_000_000;
  const listed = [{ symbol: 'BBAS3', refused: true }, { symbol: 'PETR4', refused: false }, { symbol: 'VALE3', refused: false }];
  const on = buildStatuses({ connected: true, seenAgoS: 3, symbols: [], listed }, {}, now)[0];
  assert.match(on.detail, /em sincronia: PETR4, VALE3 · recusados pelo Profit \(abra-os nele\): BBAS3/);
  const closed = buildStatuses({ connected: false, waiting: true, seenAgoS: 400, symbols: [], listed }, {}, now)[0];
  assert.match(closed.detail, /Profit fechado ou sem login: a ponte espera para sincronizar BBAS3, PETR4, VALE3/);
  assert.deepEqual([closed.state, closed.error], ['error', 'Profit fechado ou sem login']);
});

test('buildStatuses: yfinance com erro e brapi bem, Binance só quando pedida', () => {
  const now = 1_800_000_000;
  const health = { yfinance: { okAt: now - 300, errAt: now - 20, error: 'sem resposta no prazo' }, brapi: { okAt: now - 8, errAt: null, error: null } };
  const s = buildStatuses({ connected: true, seenAgoS: 1, symbols: [] }, health, now, true);
  assert.deepEqual(s.map((x) => [x.id, x.state]), [['profit', 'ok'], ['yfinance', 'error'], ['brapi', 'ok'], ['binance', 'idle']]);
  assert.match(s[1].detail, /falhando desde .*: sem resposta no prazo/);
  assert.equal(s[1].error, 'sem resposta no prazo');
  assert.match(s[2].detail, /respondeu há 8 s/);
});
