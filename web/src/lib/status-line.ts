/**
 * O que a barra de status escreve sobre o preço e sobre os candles, e em que cor (ok / aviso / erro / desligado).
 * Funções puras: a tela só desenha o resultado.
 */
import type { MarketId } from './markets';
import { CANDLE_ORDER, QUOTE_ORDER, SOURCE_LABEL, agoLabel, summarize, type Attempt, type SourceId, type SourceMode } from './sources';

export type Level = 'ok' | 'warn' | 'error' | 'off';
export type Line = { level: Level; text: string; title: string };

const clock = (s: number) => new Date(s * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const stamp = (s: number) => new Date(s * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

const label = (s: string) => SOURCE_LABEL[s as SourceId] ?? s;

export type PriceInput = {
  market: MarketId; mode: SourceMode; live: boolean; viaWs: boolean; nowS: number;
  quote: { source: string; fetchedAt: number; tradeAt?: number | null; note?: string | null; tried?: Attempt[] } | null;
  fail: { error: string; tried: Attempt[] } | null;
};

export function describePrice(i: PriceInput): Line {
  if (!i.live) return { level: 'off', text: 'Preço: desligado (botão "Preço real")', title: 'Ligue "Preço real" para acompanhar a cotação e ver de onde ela vem.' };
  if (i.market === 'binance') {
    if (i.viaWs) return { level: 'ok', text: 'Preço: Binance · websocket (tempo real)', title: 'Websocket público da Binance conectado.' };
    if (i.quote) return { level: 'ok', text: `Preço: Binance · consulta a cada 5 s · há ${agoLabel(i.nowS - i.quote.fetchedAt)}`, title: 'O websocket não está conectado: o preço vem de uma consulta à API pública da Binance.' };
    if (i.fail) return { level: 'error', text: `Preço sem dados — ${i.fail.error}`, title: i.fail.error };
    return { level: 'off', text: 'Preço: consultando…', title: '' };
  }
  if (i.fail) return { level: 'error', text: `Preço sem dados — ${i.fail.error}`, title: `Nenhuma fonte entregou o preço de agora. ${i.fail.error}` };
  const q = i.quote;
  if (!q) return { level: 'off', text: 'Preço: consultando…', title: '' };
  const primary = QUOTE_ORDER[i.mode][0];
  const age = `há ${agoLabel(i.nowS - q.fetchedAt)}`;
  const trade = q.source === 'profit' && q.tradeAt ? ` · último negócio ${clock(q.tradeAt)}` : '';
  const skipped = q.tried?.some((a) => !a.ok) ? summarize(q.tried) : '';
  const delayed = q.source === 'profit' ? 'Tempo real, direto do Profit.' : `${label(q.source)} pode atrasar alguns minutos em relação à bolsa.`;
  if (q.source !== primary) {
    return { level: 'warn', text: `Preço: ${label(q.source)} (reserva) · ${age} — ${skipped || `${label(primary)} não respondeu`}`, title: `${label(primary)} não entregou, então o preço vem de ${label(q.source)}. ${delayed}` };
  }
  if (q.note) return { level: 'warn', text: `Preço: ${label(q.source)} · ${age}${trade} — ${q.note}`, title: q.note };
  return { level: 'ok', text: `Preço: ${label(q.source)} · ${age}${trade}`, title: delayed };
}

export type CandlesInput = {
  market: MarketId; mode: SourceMode; loading: boolean; nowS: number;
  info: { source: SourceId; stale: boolean; syncedAt: number | null; tried: Attempt[]; lastLabel: string | null; firstLabel: string | null } | null;
  fail: { error: string; tried: Attempt[] } | null;
  /** Texto "29/12 18:00" quando os candles estão atrasados em relação ao pregão (lib/stale). */
  lateLabel: string | null;
};

export function describeCandles(i: CandlesInput): Line {
  if (i.fail) return { level: 'error', text: `Candles sem dados — ${i.fail.error}`, title: `Não foi possível obter os candles. ${i.fail.error}` };
  const c = i.info;
  if (!c) return { level: 'off', text: i.loading ? 'Candles: carregando…' : 'Candles: —', title: '' };
  const name = label(c.source);
  const upTo = c.lastLabel ? ` · até ${c.lastLabel}` : '';
  if (c.source === 'profit') {
    return { level: i.lateLabel ? 'warn' : 'ok', text: `Candles: Profit · minutos gravados pela ponte${c.firstLabel ? ` desde ${c.firstLabel}` : ''}${upTo}${i.lateLabel ? ' (atrasados)' : ''}`,
      title: 'O Profit não entrega histórico: estes candles são os que a ponte gravou desde que começou a rodar. Só existem de 1m a 60m.' };
  }
  if (c.source === 'b3') {
    const via = c.tried.find((a) => a.ok)?.source, bad = c.tried.some((a) => !a.ok) ? summarize(c.tried) : '';
    const base = `Candles: arquivo da B3${via ? ` + ${label(via)}` : ''}${upTo}`, closed = 'Os pregões encerrados vêm do arquivo oficial da B3.';
    if (c.stale) return { level: 'warn', text: `${base} — os mais novos não vieram: ${bad}`, title: `${closed} O de hoje é pedido à brapi e ao yfinance, e nenhum dos dois entregou. ${bad}` };
    if (i.lateLabel) return via
      ? { level: 'warn', text: `${base} — sem candle de hoje: ${label(via)} ainda não publicou, ou o papel não negociou`, title: `${closed} O preço atual não é desenhado no gráfico até o candle de hoje chegar.${bad ? ` ${bad}` : ''}` }
      : { level: 'warn', text: `${base} — sem negócios depois disso`, title: 'Pelo arquivo oficial da B3, o papel não negociou depois desta data: saiu da bolsa ou quase não tem negócios.' };
    return { level: 'ok', text: `${base}${c.syncedAt ? ` · buscados ${stamp(c.syncedAt)}` : ''}`, title: via ? `${closed} Só o de hoje vem de ${label(via)}.${bad ? ` ${bad}` : ''}` : closed };
  }
  if (c.stale) {
    const why = c.tried.find((a) => !a.ok)?.error ?? 'sem resposta';
    return { level: 'warn', text: `Candles: cache da ${name}${c.syncedAt ? ` de ${stamp(c.syncedAt)}` : ''}${upTo} — ${name} com erro: ${why}`, title: `A ${name} falhou, então estes são os últimos candles guardados no Postgres, que podem estar desatualizados. ${why}` };
  }
  const primary = CANDLE_ORDER[i.mode][0];
  if (c.source !== primary && c.tried.some((a) => !a.ok)) {
    return { level: 'warn', text: `Candles: ${name} (reserva)${upTo} — ${summarize(c.tried)}`, title: `${label(primary)} não entregou e este papel ainda não tem histórico guardado: os candles vêm de ${name} e não são gravados no cache.` };
  }
  if (i.lateLabel) return { level: 'warn', text: `Candles: ${name}${upTo} — atrasados: o provedor ainda não publicou os mais recentes`, title: 'O preço atual não é desenhado no gráfico até os candles novos chegarem.' };
  return { level: 'ok', text: `Candles: ${name}${upTo}${c.syncedAt ? ` · buscados ${stamp(c.syncedAt)}` : ''}`, title: c.source === 'brapi' ? 'Histórico guardado no Postgres e atualizado pela brapi.' : '' };
}
