import { ticker24h, type Env } from './binance';
import type { MarketId } from './markets';
import { profitQuote } from './rtd-store';
import { fetchQuote as brapiQuote } from './brapi';
import { yfQuote } from './yf';
import { recordSource } from './source-health';
import { QUOTE_ORDER, SourceError, errText, summarize, type Attempt, type SourceId, type SourceMode } from './sources';

export type Quote = {
  symbol: string; price: number; previousClose: number | null; changePct: number | null;
  /** 'profit' | 'yfinance' | 'brapi' | 'binance' */
  source: string; fetchedAt: number;
  /** Hora do último negócio (Profit). */
  tradeAt?: number | null;
  /** Aviso sobre a qualidade do preço (ex.: "pregão aberto, sem negócio há 10 min"). */
  note?: string | null;
  /** O que foi tentado, na ordem: mostra por que uma fonte foi pulada. */
  tried?: Attempt[];
};

const fromSource = (id: SourceId, symbol: string, nowS: number, lenient: boolean): Promise<Quote> =>
  id === 'profit' ? profitQuote(symbol, nowS, lenient) : id === 'yfinance' ? yfQuote(symbol) : brapiQuote(symbol);

/**
 * Preço atual. B3: segue a ordem do modo (lib/sources.ts): automático = Profit, yfinance, brapi; "Só Profit" = só o
 * Profit; "Só APIs" = yfinance, brapi. Cada falha vira uma tentativa registrada; se nenhuma fonte entrega, lança
 * SourceError com o motivo de cada uma. Binance: ticker público (fonte única).
 */
export async function liveQuote(market: MarketId, symbol: string, env: Env = 'production', mode: SourceMode = 'auto', nowS = Date.now() / 1000): Promise<Quote> {
  if (market === 'binance') {
    try { const q = await ticker24h(symbol, env); recordSource('binance', true); return { ...q, tried: [{ source: 'binance', ok: true }] }; }
    catch (e) { const error = errText(e); recordSource('binance', false, error); throw new SourceError(`Binance: ${error}`, [{ source: 'binance', ok: false, error }]); }
  }
  const tried: Attempt[] = [];
  for (const id of QUOTE_ORDER[mode]) {
    try {
      const q = await fromSource(id, symbol, nowS, mode === 'profit');
      if (id !== 'profit') recordSource(id, true);
      tried.push({ source: id, ok: true });
      return { ...q, tried };
    } catch (e) {
      const error = errText(e);
      tried.push({ source: id, ok: false, error });
      if (id !== 'profit') recordSource(id, false, error); // a saúde do Profit vem do batimento da ponte
    }
  }
  throw new SourceError(summarize(tried), tried);
}
