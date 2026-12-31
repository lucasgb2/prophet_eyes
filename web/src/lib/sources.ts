/**
 * De onde vêm os dados. Regras puras (sem rede nem banco), usadas pelo servidor e pela barra de status.
 *
 * Três modos, escolhidos pelo usuário na barra de status:
 *  - auto:   o Prophet escolhe sozinho e cai para a próxima fonte quando uma falha;
 *  - profit: só o Profit (ponte RTD); se ele não entregar, é erro, sem tentar outra fonte;
 *  - api:    só as APIs externas (yfinance e brapi); o Profit é ignorado.
 *
 * O Profit entrega preço em tempo real e os candles de minuto que a ponte gravou (sem histórico anterior);
 * o diário vem do arquivo oficial da B3, com o pregão de hoje da brapi; o intradiário, da brapi (guardado no Postgres). O yfinance é a reserva.
 */
export type SourceMode = 'auto' | 'profit' | 'api';
export type SourceId = 'profit' | 'yfinance' | 'brapi' | 'binance' | 'b3';

export const MODES: { id: SourceMode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Automático', hint: 'O Prophet escolhe: preço do Profit quando a ponte está enviando, senão yfinance, senão brapi. Candles: no diário, o arquivo oficial da B3 com o pregão de hoje da brapi; no intradiário, a brapi. O yfinance é a reserva.' },
  { id: 'profit', label: 'Só Profit', hint: 'Só dados do Profit, sem cair para outra fonte. O preço é o do Profit; os candles são os de minuto que a ponte gravou (sem histórico diário). Se o Profit não entregar, aparece o erro.' },
  { id: 'api', label: 'Só APIs', hint: 'Só yfinance e brapi; ignora o Profit. Preço: yfinance, depois brapi. Candles: no diário, o arquivo oficial da B3 com o pregão de hoje da brapi; no intradiário, a brapi. O yfinance é a reserva.' },
];

export const parseMode = (v: string | null | undefined): SourceMode => (v === 'profit' || v === 'api' ? v : 'auto');

export const SOURCE_LABEL: Record<SourceId, string> = { profit: 'Profit', yfinance: 'yfinance', brapi: 'brapi', binance: 'Binance', b3: 'arquivo da B3' };

/** Para que cada fonte serve (aparece no detalhe da barra de status). */
export const SOURCE_ROLE: Record<SourceId, string> = {
  profit: 'preço em tempo real e candles de minuto gravados pela ponte (B3)',
  yfinance: 'preço atual (pode atrasar alguns minutos) e candles de reserva (B3)',
  brapi: 'candles intradiários (guardados no Postgres), o pregão de hoje no diário e preço de reserva (B3)',
  binance: 'preço e candles (cripto)',
  b3: 'diário oficial de todos os papéis, publicado à noite (gráficos, robôs, avisos e testes no diário)',
};

/** Ordem de tentativa do preço atual da B3 em cada modo. */
export const QUOTE_ORDER: Record<SourceMode, SourceId[]> = { auto: ['profit', 'yfinance', 'brapi'], profit: ['profit'], api: ['yfinance', 'brapi'] };
/** Ordem de tentativa dos candles da B3 em cada modo. */
export const CANDLE_ORDER: Record<SourceMode, SourceId[]> = { auto: ['brapi', 'yfinance'], profit: ['profit'], api: ['brapi', 'yfinance'] };

export type Attempt = { source: SourceId; ok: boolean; error?: string };

/** Nenhuma fonte entregou. Leva o que cada uma respondeu, para a tela mostrar o motivo de cada uma. */
export class SourceError extends Error {
  constructor(message: string, public attempts: Attempt[]) { super(message); this.name = 'SourceError'; }
}

/** "Profit: ponte parada · yfinance: sem resposta": só as tentativas que falharam. */
export function summarize(attempts: Attempt[]): string {
  const bad = attempts.filter((a) => !a.ok);
  return bad.length ? bad.map((a) => `${SOURCE_LABEL[a.source]}: ${a.error ?? 'falhou'}`).join(' · ') : 'sem dados';
}

/** Texto curto e legível de um erro de rede ou de serviço. */
export function errText(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string } } | null;
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'sem resposta no prazo';
  const msg = String(err?.message ?? e ?? 'erro desconhecido').replace(/\s+/g, ' ').trim();
  const code = err?.cause?.code;
  return (code && !msg.includes(code) ? `${msg} (${code})` : msg).slice(0, 180);
}

/** "há 5 s", "há 3 min", "há 2 h", "há 4 d" (devolve só o intervalo: "5 s", "3 min"...). */
export function agoLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return `${s} s`;
  if (s < 90 * 60) return `${Math.round(s / 60)} min`;
  if (s < 36 * 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
}

export type SourceState = 'ok' | 'error' | 'idle';

/**
 * Estado de uma fonte pelo que se viu dela: a última tentativa foi erro (error), deu certo há pouco (ok)
 * ou faz tempo que ninguém a usa (idle: não dá para afirmar nada).
 */
export function sourceState(okAt: number | null, errAt: number | null, nowS: number, idleAfterS = 600): SourceState {
  if (errAt != null && (okAt == null || errAt > okAt)) return 'error';
  if (okAt != null && nowS - okAt <= idleAfterS) return 'ok';
  return 'idle';
}

export type SourceStatus = {
  id: SourceId; label: string; role: string; state: SourceState;
  /** Frase pronta para a tela. */
  detail: string; okAt: number | null; errAt: number | null; error: string | null;
};

export type BridgeBrief = {
  connected: boolean; seenAgoS: number | null; symbols: { symbol: string; tradeAt: number | null }[];
  /** A ponte está viva, à espera de o Profit abrir e o login terminar. */
  waiting?: boolean;
  /** A lista de RTD do Profit. */
  listed?: { symbol: string; refused: boolean }[];
};
export type Health = Record<string, { okAt: number | null; errAt: number | null; error: string | null }>;

const clock = (epochS: number) => new Date(epochS * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Monta o estado de cada fonte para a barra de status. `binance` só entra quando pedido. */
export function buildStatuses(bridge: BridgeBrief, health: Health, nowS: number, withBinance = false): SourceStatus[] {
  const out: SourceStatus[] = [];
  const last = bridge.symbols.reduce<{ symbol: string; tradeAt: number } | null>((best, s) => (s.tradeAt != null && (!best || s.tradeAt > best.tradeAt) ? { symbol: s.symbol, tradeAt: s.tradeAt } : best), null);
  const listed = bridge.listed ?? [], refused = listed.filter((s) => s.refused).map((s) => s.symbol);
  const synced = listed.filter((s) => !s.refused).map((s) => s.symbol);
  out.push({
    id: 'profit', label: SOURCE_LABEL.profit, role: SOURCE_ROLE.profit,
    state: bridge.connected ? 'ok' : bridge.seenAgoS == null ? 'idle' : 'error',
    detail: bridge.connected
      ? `ponte enviando · ${listed.length ? `em sincronia: ${synced.join(', ') || 'nenhum'}` : `${bridge.symbols.length} papel(is)`}${refused.length ? ` · recusados pelo Profit (abra-os nele): ${refused.join(', ')}` : ''}${last ? ` · último negócio ${last.symbol} às ${clock(last.tradeAt)}` : ''}`
      : bridge.waiting ? `Profit fechado ou sem login: a ponte espera${listed.length ? ` para sincronizar ${listed.map((s) => s.symbol).join(', ')}` : ''}`
      : bridge.seenAgoS == null ? 'a ponte ainda não enviou nada ao Prophet' : `ponte parada: última cotação há ${agoLabel(bridge.seenAgoS)} (a ponte não está rodando)`,
    okAt: bridge.seenAgoS == null ? null : nowS - bridge.seenAgoS, errAt: null,
    error: bridge.connected || bridge.seenAgoS == null ? null : bridge.waiting ? 'Profit fechado ou sem login' : `ponte parada há ${agoLabel(bridge.seenAgoS)}`,
  });
  for (const id of (withBinance ? ['yfinance', 'brapi', 'binance'] : ['yfinance', 'brapi']) as SourceId[]) {
    const h = health[id] ?? { okAt: null, errAt: null, error: null };
    const state = sourceState(h.okAt, h.errAt, nowS);
    out.push({
      id, label: SOURCE_LABEL[id], role: SOURCE_ROLE[id], state, okAt: h.okAt, errAt: h.errAt, error: state === 'error' ? h.error : null,
      detail: state === 'error' ? `falhando desde ${h.errAt != null ? clock(h.errAt) : '?'}: ${h.error ?? 'erro'}`
        : state === 'ok' ? `respondeu há ${agoLabel(nowS - h.okAt!)}`
        : h.okAt != null ? `sem consulta recente (última resposta há ${agoLabel(nowS - h.okAt)})` : 'ainda sem consulta desde que o Prophet iniciou',
    });
  }
  return out;
}
