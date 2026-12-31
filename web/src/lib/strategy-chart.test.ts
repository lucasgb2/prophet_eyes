import test from 'node:test';
import assert from 'node:assert/strict';
import { ema } from './indicators';
import { sameRules, previous, strategyPlan } from './strategy';
import { CATALOG } from './strategy-catalog';
import { guides, strategyChart } from './strategy-chart';
import { paperTrades, rng, testStrategy, type Criterion, type Paper, type StrategyTest } from './strategy-test';
import { helpAnswer, howLong, judged, paperBasis, profitAnswer, universeBasis, usedLess } from './strategy-text';
import type { Candle } from './types';

const DAY = 86400, T0 = Date.UTC(2020, 0, 2, 3) / 1000;
function walk(n: number, seed: number, from = 0): Candle[] {
  const r = rng(seed); let p = 50;
  return Array.from({ length: n }, (_, i) => {
    const open = p * (1 + (r() - 0.5) * 0.01), close = open * (1 + (r() - 0.49) * 0.04);
    p = close;
    return { time: T0 + (from + i) * DAY, open, high: Math.max(open, close) * (1 + r() * 0.015), low: Math.min(open, close) * (1 - r() * 0.015), close, volume: 1000 + Math.floor(r() * 5000) };
  });
}
const paper = (candles: Candle[], symbol = 'TESTE'): Paper => ({ symbol, candles, eligible: candles.map(() => true) });
const def = (key: string) => CATALOG.find((t) => t.key === key)!.def;

test('máxima e mínima anteriores: só os n candles antes de cada um, sem contar o próprio', () => {
  const c = walk(60, 5);
  for (const n of [1, 2, 20]) for (const side of ['high', 'low'] as const) {
    const got = previous(c, n, side);
    c.forEach((_, i) => { const past = c.slice(Math.max(0, i - n), i).map((x) => x[side]); assert.equal(got[i], i < n ? null : side === 'high' ? Math.max(...past) : Math.min(...past)); });
  }
});

test('mesmas regras: a ordem das chaves não conta, um número diferente conta', () => {
  const a = def('mola'), swap = (x: unknown): unknown => (Array.isArray(x) ? x.map(swap) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).reverse().map(([k, v]) => [k, swap(v)])) : x);
  assert.notEqual(JSON.stringify(a), JSON.stringify(swap(a)));
  assert.ok(sameRules(a, swap(a)));
  assert.ok(!sameRules(a, { ...a, exit: { ...a.exit, maxBars: 16 } }));
  assert.ok(!sameRules(a, null) && !sameRules(undefined, undefined), 'o que não é estratégia não é igual a nada');
});

test('linhas do gráfico: o que cada regra olha no preço, sem repetir', () => {
  const names = (key: string) => guides(def(key)).map((g) => g.name);
  assert.deepEqual(names('medias-9-21'), ['EMA 9', 'EMA 21']);
  assert.deepEqual(names('tartarugas-20'), ['Máxima dos 20 anteriores', 'Mínima dos 10 anteriores']);
  assert.deepEqual(names('ifr2'), ['Média 200', 'Máxima dos 2 anteriores'], 'o alvo que anda também aparece');
  assert.deepEqual(names('mola'), ['Mínima dos 20 anteriores', 'Média 200']);
  for (const t of CATALOG) { const g = names(t.key); assert.ok(g.length <= 4 && new Set(g).size === g.length, t.key); }
  const many = { ...def('mola'), steps: [{ conds: [5, 10, 15, 20, 25].map((n) => ({ t: 'above_ma' as const, ma: 'sma' as const, n })) }] };
  assert.equal(guides(many).length, 4);
});

test('gráfico: as mesmas operações do teste, o sinal no candle antes da compra e as linhas no candle certo', () => {
  for (const key of ['ponto-continuo', 'setup-9-1', 'ifr2', 'tartarugas-20']) {
    const c = walk(900, 77), s = def(key), g = strategyChart([paper(c)], s), { trades } = paperTrades(c, s);
    assert.ok(g.ops.length >= 5, `${key}: ${g.ops.length}`);
    assert.deepEqual(g.ops.map((o) => [o.entryTime, o.exitTime, o.retPct]), trades.map((t) => [t.entryTime, t.exitTime, t.retPct]));
    assert.equal(testStrategy([paper(c)], s, 'symbol', { timeframe: '1d', placebo: false }).n, g.ops.length);
    const at = new Map(c.map((x, i) => [x.time, i])), plan = strategyPlan(c, s);
    for (const o of g.ops) {
      assert.equal(o.steps.length, s.steps.length);
      assert.ok(o.steps.every((t, i) => !i || t >= o.steps[i - 1]), 'passos em ordem');
      assert.equal(at.get(o.steps.at(-1)!)! + 1, at.get(o.entryTime), 'compra no candle seguinte ao último passo');
      assert.ok(plan.signal[at.get(o.steps.at(-1)!)!]);
      assert.ok(o.stop == null || o.stop < o.entryPrice); assert.ok(o.target == null || o.target > o.entryPrice);
    }
  }
  const c = walk(300, 9), g = strategyChart([paper(c)], def('medias-9-21')), e9 = ema(c.map((x) => x.close), 9);
  assert.deepEqual(g.lines[0].points, c.flatMap((x, i) => (e9[i] == null ? [] : [{ time: x.time, value: e9[i]! }])));
});

test('gráfico: um papel que sumiu e voltou mostra os dois trechos, e a média não atravessa o buraco', () => {
  const a = walk(120, 3), b = walk(120, 4, 400), s = def('medias-9-21'), g = strategyChart([paper(a), paper(b)], s);
  assert.equal(g.candles.length, 240);
  assert.equal(g.ops.length, paperTrades(a, s).trades.length + paperTrades(b, s).trades.length);
  assert.equal(g.lines[1].points.find((p) => p.time >= b[0].time)!.time, strategyChart([paper(b)], s).lines[1].points[0].time);
});

test('curva: conta as operações abertas no fim, e o BOVA11 parte de 100 no primeiro dia em comum', () => {
  const hold = { steps: [{ conds: [{ t: 'bullish' as const }] }], window: 1, exit: { stopPct: null, targetPct: null, maxBars: 200 } };
  const c = walk(250, 11), bova = walk(200, 12, 50);
  const r = testStrategy([paper(c)], hold, 'symbol', { timeframe: '1d', placebo: false, bova });
  assert.equal(r.openAtEnd, 1); assert.equal(r.trades.at(-1)!.reason, 'em aberto');
  assert.equal(r.bova!.from, bova[0].time);
  assert.ok(r.series.filter((x) => x.t < bova[0].time).every((x) => x.b == null));
  const first = r.series.find((x) => x.b != null)!, day = bova.find((x) => x.time === first.t)!;
  assert.ok(Math.abs(first.b! - day.close / bova[0].open) < 1e-12);
  assert.ok(Math.abs(r.series.at(-1)!.b! - bova.at(-1)!.close / bova[0].open) < 1e-12);
});

const answered = (over: Partial<StrategyTest> = {}, fails: string[] = []): StrategyTest => ({
  v: 2, mode: 'universe', market: 'b3', symbol: null, n: 400, minTrades: 100, meanPct: 0.8, totalReturnPct: null, openAtEnd: 0, verdict: fails.length ? 'reprovada' : 'aprovada',
  ruler: { meanPct: 0.3, edgePct: 0.5, ciLow: 0.1, ciHigh: 0.9, notAbove: 0.01 },
  criteria: ['media', 'regua', 'intervalo', 'placebo', 'metades'].map((id): Criterion => ({ id, label: id, ok: !fails.includes(id), detail: id === 'intervalo' ? 'de -0,10 a +1,10 p.p.' : '' })), ...over,
} as StrategyTest);

test('deu lucro? o resultado e, quando há, o CDI dos mesmos dias', () => {
  const paper = (totalReturnPct: number, over: Partial<StrategyTest> = {}) => profitAnswer(answered({ mode: 'symbol', symbol: 'PETR4', n: 8, totalReturnPct, ...over }));
  assert.deepEqual(paper(-2.7), { head: 'Não', text: 'R$ 10.000 viraram R$ 9.730 em 8 operações, já com o custo e reinvestindo tudo.' });
  assert.equal(paper(12, { verdict: 'reprovada', n: 1 }).head, 'Sim', 'reprovada também pode ter dado lucro');
  assert.match(paper(12, { openAtEnd: 1 }).text, /viraram R\$ 11\.200 .* A última ainda estava aberta/);
  assert.match(paper(12, { market: 'binance' }).text, /^10\.000 viraram 11\.200/, 'fora da B3 a moeda é a do par');
  assert.deepEqual(profitAnswer(answered({ meanPct: 0.53 })), { head: 'Sim', text: 'Com R$ 10.000 em cada operação, o lucro médio foi de R$ 53 por operação, já com o custo.' });
  assert.deepEqual(profitAnswer(answered({ meanPct: -0.21 }, ['media'])), { head: 'Não', text: 'Com R$ 10.000 em cada operação, a perda média foi de R$ 21 por operação, já com o custo.' });
  assert.equal(profitAnswer(answered({ n: 0, meanPct: null })).head, 'Sem operações');
  assert.match(profitAnswer(answered({ meanPct: 0.53, cdi: { meanPct: 0.88, totalPct: null } })).text, /já com o custo\. O CDI daria R\$ 88 nos mesmos dias \(os dividendos das ações não entram na conta\)\.$/);
  assert.match(paper(12, { cdi: { meanPct: 0.5, totalPct: 31 } }).text, /reinvestindo tudo\. No CDI, só nos dias em que a regra esteve comprada, virariam R\$ 13\.100 \(os dividendos das ações não entram na conta\)\.$/);
});

test('a regra ajudou? fala do que pesou primeiro e não cita a régua nova em teste antigo', () => {
  const r = answered, minus = { meanPct: 0, edgePct: -0.2, ciLow: -1, ciHigh: 1, notAbove: null };
  assert.match(helpAnswer(r()).text, /^Cada operação rendeu em média 0,50 p\.p\. a mais que comprar todas as ações líquidas .* passou em todos os critérios/);
  assert.equal(helpAnswer(r()).head, 'Sim');
  assert.match(helpAnswer(r({ n: 40, verdict: 'inconclusiva' })).text, /^Foram só 40 operações, e é preciso ter 100/);
  assert.match(helpAnswer(r({ n: 1, verdict: 'inconclusiva' })).text, /^Foi só 1 operação,/);
  assert.deepEqual(helpAnswer(r({ n: 0, verdict: 'inconclusiva' })), { head: 'Não dá para saber', text: 'Sem operações, não há o que comparar.' });
  const worse = helpAnswer(r({ ruler: minus }, ['regua', 'intervalo']));
  assert.equal(worse.head, 'Não', 'deu lucro, mas o mesmo tempo comprado sem a regra rendeu mais');
  assert.match(worse.text, /0,20 p\.p\. a menos que comprar todas .* Falhou em 2 de 5 critérios\.$/);
  assert.equal(helpAnswer(r({}, ['intervalo'])).head, 'Não provou');
  assert.match(helpAnswer(r({}, ['intervalo'])).text, /ainda cabe no acaso \(o intervalo de 95% vai de -0,10 a \+1,10 p\.p\.\)\. Falhou em 1 de 5/);
  assert.match(helpAnswer(r({}, ['media'])).text, /mesmo assim perdeu dinheiro/);
  assert.match(helpAnswer(r({}, ['placebo'])).text, /preços embaralhados/);
  assert.match(helpAnswer(r({}, ['metades'])).text, /uma parte do período/);
  assert.match(helpAnswer(r({ v: undefined as never, mode: 'symbol', symbol: 'PETR4' }, ['regua', 'intervalo'])).text, /a régua antiga/);
  for (const { text } of [helpAnswer(r()), helpAnswer(r({}, ['media', 'regua', 'intervalo', 'placebo', 'metades'])), worse]) assert.ok(!/\.\./.test(text), text);
});

test('o BOVA11 não entra na conta, nem nos testes guardados de quando ele era um critério', () => {
  const old = answered({}, ['intervalo']);
  old.criteria.push({ id: 'bova', label: 'bova', ok: false, detail: '' });
  assert.equal(judged(old).length, 5);
  assert.match(helpAnswer(old).text, /Falhou em 1 de 5 critérios/);
  assert.ok(!/BOVA11/.test(helpAnswer(old).text + profitAnswer(old).text));
});

test('inconclusiva: diz quanto histórico faltaria, ou que ele é curto', () => {
  const at = (d: string) => Date.parse(`${d}T03:00:00Z`) / 1000;
  const r = (over: Partial<StrategyTest>) => helpAnswer({ v: 2, mode: 'symbol', symbol: 'PETR4', n: 8, minTrades: 30, verdict: 'inconclusiva', criteria: [], ruler: {}, from: at('2021-11-22'), to: at('2026-12-29'), ...over } as unknown as StrategyTest).text;
  assert.match(r({}), /^Foram só 8 operações, e é preciso ter 30 para julgar\. Nesse ritmo, seriam precisos uns 19 anos de histórico\./);
  assert.match(r({ mode: 'universe', n: 19, minTrades: 100 }), /uns 22 anos/); // sem contar o primeiro ano, em que nenhum papel entra
  assert.match(r({ n: 60, from: at('2026-09-30') }), /^O histórico cobre só 3 meses, uma fase só do mercado, e é preciso ter pelo menos um ano/);
  assert.match(r({ from: null, to: null }), /para julgar\. Os números/);
  assert.deepEqual([0, 14 / 365.25, 0.15, 1, 1.9, 2.4].map(howLong), ['1 dia', '14 dias', '2 meses', '12 meses', '23 meses', '2 anos']);
});

test('o destaque de em que dados os números se apoiam', () => {
  const at = (d: string) => Date.parse(`${d}T03:00:00Z`) / 1000, d = { candles: 1273, from: at('2021-11-22'), to: at('2026-12-29'), noVolume: 0, level: 'ok' as const };
  const t = (o: object = {}) => ({ papers: 115, from: at('2021-11-22'), to: at('2026-12-29'), firstAt: at('2022-11-28') as number | null, ...o });
  const u = universeBasis([t(), t({ firstAt: at('2023-02-01') })]);
  assert.equal(u.title, 'Gráfico diário (1d), nas 50 ações mais negociadas da B3 em cada dia');
  assert.deepEqual(u.lines, ['Cada linha é uma estratégia e soma as operações de todos os papéis: 115 passaram por essa lista no período.', 'Operações de nov/2022 a dez/2026, já com 0,2% de custo em cada uma.']);
  assert.equal(universeBasis([]).lines.length, 1, 'sem teste nenhum: não inventa período');
  assert.match(universeBasis([t(), t({ papers: 118, to: at('2027-03-01'), firstAt: null })]).lines.at(-1)!, /^Há testes que param em 29\/12\/2026/);
  // a base cresceu para trás: diz quais testes são de antes, e não reclama dos que já são da base de agora
  const span = { from: at('2012-01-02'), to: at('2026-12-29') }, long = t({ papers: 181, from: span.from, firstAt: at('2013-01-08') });
  assert.equal(universeBasis([], span).lines[1], 'O diário oficial da B3 guardado aqui vai de jan/2012 a dez/2026.');
  assert.equal(universeBasis([long, long], span).lines.length, 2);
  assert.equal(universeBasis([t(), t(), long], span).lines.at(-1), '2 testes são de quando o histórico começava em nov/2021. Agora ele começa em jan/2012: teste de novo para comparar no período inteiro.');
  assert.match(universeBasis([t(), long], span).lines.at(-1)!, /^Um teste é de quando/);
  assert.deepEqual([usedLess(t(), span.from), usedLess(long, span.from), usedLess(t(), null), usedLess({ from: span.from + 40 * 86400 }, span.from)], [true, false, false, false]);

  assert.deepEqual([paperBasis('PETR4', '1d', d).tone, paperBasis('PETR4', '1d', d).title], ['ok', 'Só PETR4 no gráfico diário (1d)']);
  assert.match(paperBasis('PETR4', '1d', d).lines[0], /^1\.273 candles, de 22\/11\/2021 a 29\/12\/2026\./);
  const none = paperBasis('EMBR3', '60m', { candles: 0, from: null, to: null, noVolume: 0, level: 'none', error: 'fora do ar' });
  assert.deepEqual([none.tone, none.title, none.lines.length, none.detail], ['bad', 'Sem dados para backtest: EMBR3 no gráfico de 60 minutos (60m)', 1, 'fora do ar'], 'a resposta crua das fontes não vai para o texto');
  assert.match(paperBasis('X', '1d', { ...d, candles: 40, level: 'none' }).lines[0], /^São só 40 candles, e o teste precisa de pelo menos 60/);
  const short = paperBasis('PETR4', '15m', { ...d, from: at('2026-09-30'), level: 'short' });
  assert.ok(short.tone === 'warn' && short.title.startsWith('Pouco histórico') && /só 3 meses/.test(short.lines[0]));
  assert.match(paperBasis('PETZ3', '1d', { ...d, level: 'ended' }).lines[0], /Os candles param aí: o papel saiu da bolsa ou quase não negocia\.$/);
  // troca de código: no diário a série já junta os dois; nos outros timeframes, só avisa
  assert.equal(paperBasis('EMBR3', '1d', { ...d, now: 'EMBJ3' }).lines[1], 'EMBR3 mudou de código: agora é EMBJ3. A série daqui já junta os dois.');
  assert.equal(paperBasis('EMBR3', '60m', { ...d, now: 'EMBJ3' }).lines[1], 'EMBR3 mudou de código: agora é EMBJ3.');
  assert.equal(paperBasis('EMBJ3', '1d', { ...d, before: ['EMBR3'] }).lines[1], 'Inclui o tempo em que o código era EMBR3.');
  assert.equal(paperBasis('EMBJ3', '60m', { ...d, before: ['EMBR3'] }).lines.length, 1);
  assert.equal(paperBasis('EMBR3', '60m', { candles: 0, from: null, to: null, noVolume: 0, level: 'none', now: 'EMBJ3' }).lines.at(-1), 'EMBR3 mudou de código: agora é EMBJ3.');
  // volume: só fala quando falta mesmo e há estratégia que olha
  const holes = { ...d, noVolume: 0.09 };
  assert.match(paperBasis('PETR4', '60m', holes, ['Choque de notícia']).lines[1], /^9% dos candles .*: Choque de notícia\.$/);
  assert.equal(paperBasis('PETR4', '60m', holes).lines.length, 1);
  assert.equal(paperBasis('PETR4', '60m', { ...d, noVolume: 0.01 }, ['Choque de notícia']).lines.length, 1);
});
