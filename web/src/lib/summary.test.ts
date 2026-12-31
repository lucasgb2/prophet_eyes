import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summaryDue, summaryText, type SummaryData } from './summary';

const at = (iso: string) => Date.parse(`${iso}-03:00`) / 1000;
const base: SummaryData = { now: at('2026-11-30T08:30:00'), positions: [], scanDay: at('2026-11-27T00:00:00'), scanLate: false, signals: [], watched: 2, robots: [], problems: [] };
const pos = (id: number, symbol: string, price: number | null, stopLoss: number | null) =>
  ({ id, market: 'b3' as const, symbol, qty: 100, entryPrice: 10, entryTime: 0, stopLoss, stopGain: null, price });

test('resumo: só nos dias de pregão, das 08:30 ao meio-dia de Brasília', () => {
  assert.equal(summaryDue(at('2026-11-30T08:29:00')), false);
  assert.equal(summaryDue(at('2026-11-30T08:30:00')), true);
  assert.equal(summaryDue(at('2026-11-30T11:59:00')), true);
  assert.equal(summaryDue(at('2026-11-30T12:00:00')), false);
  assert.equal(summaryDue(at('2026-11-29T09:00:00')), false); // domingo
});

test('resumo: sem nada registrado ainda diz o que há', () => {
  const t = summaryText(base);
  assert.match(t, /Nenhuma posição aberta/);
  assert.match(t, /Nenhum sinal nos 2 papéis/);
  assert.match(t, /Tarefas do app funcionando/);
  assert.doesNotMatch(t, /ROBÔS/);
});

test('resumo: posições do pior para o melhor, com totais, sinais e problemas', () => {
  const t = summaryText({
    ...base,
    positions: [pos(1, 'FOLG3', 12, 8), pos(2, 'SEMS3', 10, null), pos(3, 'ROMP3', 8, 9), pos(4, 'COTA3', null, 9)],
    signals: [{ symbol: 'PETR4', changePct: -1.25, signals: [{ id: 'rsi', side: 1 }, { id: 'macd', side: -1 }] }],
    scanLate: true, problems: ['Backup do banco'],
  });
  assert.ok(t.indexOf('ROMP3') < t.indexOf('SEMS3') && t.indexOf('SEMS3') < t.indexOf('FOLG3'));
  assert.match(t, /ROMP3 .*abaixo do stop/);
  assert.match(t, /SEMS3 .*sem stop/);
  assert.match(t, /COTA3: sem cotação/);
  assert.match(t, /Total em R\$:.*\(fora 1 sem stop\)/);
  assert.match(t, /PETR4 \(-1,3%\) · compra: .+ · venda: /);
  assert.match(t, /atrasada/);
  assert.match(t, /Parado: Backup do banco/);
});

test('resumo: cabe numa mensagem do Telegram', () => {
  const many = Array.from({ length: 300 }, (_, i) => pos(i, `PAP${i}`, 10, 9));
  const t = summaryText({ ...base, positions: many });
  assert.ok(t.length <= 4000);
  assert.match(t, /e mais 285/);
});
