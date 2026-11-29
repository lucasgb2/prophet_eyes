import { ticker24h, type Env } from './binance';
import type { MarketId } from './markets';

export type Quote = { symbol: string; price: number; previousClose: number | null; changePct: number | null; source: string; fetchedAt: number };

/** Preço atual. B3: serviço yfinance (container `quotes`; o Yahoo pode atrasar alguns minutos). Binance: ticker público. */
export async function liveQuote(market: MarketId, symbol: string, env: Env = 'production'): Promise<Quote> {
  if (market === 'binance') return ticker24h(symbol, env);
  const r = await fetch(`${process.env.QUOTES_URL ?? 'http://quotes:8000'}/quote?symbol=${symbol}`, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? 'sem cotação');
  return body;
}
