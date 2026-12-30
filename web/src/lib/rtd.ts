/**
 * Ponte do RTD do Profit: o programa em bridge/ lê as cotações do Profit (Nelogica/Toro) e envia para
 * POST /api/ingest/quotes. Aqui ficam as regras puras: validar o que chega, achar o horário da cotação,
 * decidir se ela ainda vale como "preço agora" e montar os candles de 1 minuto.
 */
import { MARKETS } from './markets';
import { agoLabel } from './sources';
import type { Candle, Timeframe } from './types';

export type Snap = {
  symbol: string; last: number;
  open: number | null; high: number | null; low: number | null; prevClose: number | null;
  /** Acumulados do dia: quantidade de papéis, volume financeiro e número de negócios. */
  qty: number | null; fin: number | null; trades: number | null;
  /** Hora do último negócio ("HH:MM:SS", Brasília). */
  hor: string | null;
};

export const MAX_SNAPS = 50;
/** Uma cotação do Profit vale como "preço agora" por este tempo desde que chegou. */
export const FRESH_S = 30;
/** Diferença máxima aceita entre a hora do último negócio e a hora em que a cotação chegou. */
const MAX_SKEW_S = 600;
const BRT = 3 * 3600;

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);

/** Valida o corpo recebido. Cotação inválida é descartada (e contada), nunca guardada. */
export function parseSnaps(body: unknown): { snaps: Snap[]; rejected: number } {
  const list = (body as { quotes?: unknown })?.quotes;
  if (!Array.isArray(list)) throw new Error('quotes ausente');
  if (list.length > MAX_SNAPS) throw new Error(`no máximo ${MAX_SNAPS} cotações por envio`);
  const snaps: Snap[] = [];
  let rejected = 0;
  for (const q of list) {
    const r = q as Record<string, unknown> | null;
    const symbol = typeof r?.symbol === 'string' ? r.symbol.toUpperCase() : '';
    const last = num(r?.last);
    const prev = num(r?.prevClose);
    const hor = typeof r?.hor === 'string' && /^\d{2}:\d{2}:\d{2}$/.test(r.hor) ? r.hor : null;
    // preço zerado ou salto absurdo sobre o fechamento anterior (a B3 para o papel antes disso) = dado ruim
    const bad = !MARKETS.b3.symbolRe.test(symbol) || last == null || last <= 0 || last > 1e6
      || (prev != null && prev > 0 && Math.abs(last / prev - 1) > 0.5);
    if (bad) { rejected++; continue; }
    snaps.push({ symbol, last: last!, open: num(r!.open), high: num(r!.high), low: num(r!.low), prevClose: prev,
      qty: num(r!.qty), fin: num(r!.fin), trades: num(r!.trades), hor });
  }
  return { snaps, rejected };
}

/**
 * Instante (epoch s) do último negócio: a hora informada no dia de Brasília mais próximo de agora.
 * Sem hora, ou longe demais de agora (antes da abertura o Profit ainda mostra o último negócio de ontem,
 * ou o relógio está errado), não dá para saber quando foi: devolve null.
 */
export function quoteTime(hor: string | null, nowS: number): number | null {
  if (!hor) return null;
  const [h, m, s] = hor.split(':').map(Number);
  const midnight = Math.floor((nowS - BRT) / 86400) * 86400 + BRT; // 00:00 de Brasília de hoje, em epoch
  const at = [-86400, 0, 86400].map((d) => midnight + d + h * 3600 + m * 60 + s);
  const best = at.reduce((a, b) => (Math.abs(b - nowS) < Math.abs(a - nowS) ? b : a));
  return Math.abs(best - nowS) <= MAX_SKEW_S ? best : null;
}

export const minuteOf = (t: number) => Math.floor(t / 60) * 60;

/** Com o pregão aberto, o último negócio não pode ser mais velho que isto (senão o Profit perdeu a conexão). */
export const MAX_TRADE_AGE_S = 300;

/**
 * A cotação guardada ainda serve como preço atual? Precisa ter chegado há pouco (a ponte reenvia a cada
 * poucos segundos, mesmo sem mudança) e, com o pregão aberto, o último negócio precisa ser recente.
 */
export function isFresh(receivedS: number, tradeS: number | null, nowS: number, open: boolean): boolean {
  if (nowS - receivedS > FRESH_S || nowS < receivedS - 5) return false; // velha, ou "do futuro" (relógio errado)
  return !open || (tradeS != null && nowS - tradeS <= MAX_TRADE_AGE_S);
}

export type ProfitJudge = { ok: true; note: string | null } | { ok: false; reason: string };

/**
 * O que o Profit entregou serve como preço atual, e se não, por quê (a tela mostra o motivo).
 * `lenient` (modo "Só Profit"): com o pregão aberto e sem negócio recente ainda devolve o último preço,
 * mas avisa em `note`; sem isso (modo automático) o preço é recusado e vale a próxima fonte.
 */
export function judgeProfit(row: { receivedS: number; tradeS: number | null } | undefined, nowS: number, open: boolean, lenient = false): ProfitJudge {
  if (!row) return { ok: false, reason: 'a ponte nunca enviou este papel (ele está na lista de symbols do bridge.json?)' };
  if (nowS < row.receivedS - 5) return { ok: false, reason: 'o relógio do Prophet e o da ponte não batem' };
  if (nowS - row.receivedS > FRESH_S) return { ok: false, reason: `a ponte parou de enviar (última cotação há ${agoLabel(nowS - row.receivedS)}; Profit fechado ou ponte parada)` };
  if (open && (row.tradeS == null || nowS - row.tradeS > MAX_TRADE_AGE_S)) {
    const since = row.tradeS == null ? 'sem hora do último negócio' : `sem negócio há ${agoLabel(nowS - row.tradeS)}`;
    return lenient ? { ok: true, note: `pregão aberto, ${since}` } : { ok: false, reason: `pregão aberto, ${since} (o Profit pode ter perdido a conexão)` };
  }
  return { ok: true, note: null };
}

/** Timeframes que dá para montar com os candles de minuto da ponte. */
export const PROFIT_MINUTES: Partial<Record<Timeframe, number>> = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '60m': 60 };
const OPEN_GRACE_MIN = 10 * 60 + 5; // até 10:05 o primeiro minuto gravado do dia ainda é o da abertura

/**
 * Candles de 5/15/30/60 min a partir dos de 1 min (o relógio de Brasília e o UTC diferem em horas inteiras,
 * então dividir o epoch alinha com 10:00, 10:05...). Se a ponte começou a gravar no meio do dia, o primeiro
 * minuto gravado traria TODO o volume acumulado até ali: esse volume é zerado (desconhecido) em vez de inflado.
 */
export function aggregateMinutes(mins: Minute[], tf: Timeframe): Candle[] {
  const size = (PROFIT_MINUTES[tf] ?? 0) * 60;
  if (!size) throw new Error(`só tem candles de minuto (1m a 60m), não de ${tf}`);
  const dayOf = (t: number) => Math.floor((t - BRT) / 86400);
  const out: Candle[] = [];
  let day = NaN;
  for (const m of mins) {
    let volume = m.volume;
    if (dayOf(m.time) !== day) {
      day = dayOf(m.time);
      const minuteOfDay = Math.floor(((m.time - BRT) % 86400) / 60);
      if (minuteOfDay > OPEN_GRACE_MIN) volume = 0; // a ponte entrou depois da abertura
    }
    const t = Math.floor(m.time / size) * size;
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, m.high); last.low = Math.min(last.low, m.low);
      last.close = m.close; last.volume += volume;
    } else out.push({ time: t, open: m.open, high: m.high, low: m.low, close: m.close, volume });
  }
  return out;
}

export type Minute = { time: number; open: number; high: number; low: number; close: number; volume: number; financial: number; trades: number };
export type MinuteRow = { time: number; open: number; high: number; low: number; close: number; qty: number | null; fin: number | null; trades: number | null };

/**
 * Candles de 1 minuto a partir das linhas guardadas. O Profit só informa acumulados do dia, então o volume
 * de cada minuto é a diferença para o maior acumulado já visto no mesmo dia (o primeiro minuto do dia começa
 * do zero). Minuto sem acumulado fica com 0 e o aumento aparece no minuto seguinte; acumulado que diminui
 * (dado ruim) também fica com 0 e não vira base.
 */
export function toMinutes(rows: MinuteRow[]): Minute[] {
  const dayOf = (t: number) => Math.floor((t - BRT) / 86400);
  const out: Minute[] = [];
  let day = NaN;
  let base = { qty: 0, fin: 0, trades: 0 };
  for (const r of rows) {
    if (dayOf(r.time) !== day) { day = dayOf(r.time); base = { qty: 0, fin: 0, trades: 0 }; }
    const step = (v: number | null, k: keyof typeof base) => {
      if (v == null) return 0;
      const d = Math.max(0, v - base[k]);
      base[k] = Math.max(base[k], v);
      return d;
    };
    out.push({ time: r.time, open: r.open, high: r.high, low: r.low, close: r.close,
      volume: step(r.qty, 'qty'), financial: step(r.fin, 'fin'), trades: step(r.trades, 'trades') });
  }
  return out;
}
