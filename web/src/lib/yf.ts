import type { Quote } from './quote';
import type { Candle, Timeframe } from './types';

const base = () => process.env.QUOTES_URL ?? 'http://quotes:8000';

/** Preço atual pelo serviço yfinance (container `quotes`; o Yahoo pode atrasar alguns minutos). */
export async function yfQuote(symbol: string): Promise<Quote> {
  const r = await fetch(`${base()}/quote?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `serviço yfinance respondeu ${r.status}`);
  return body;
}

/** Candles pelo yfinance (reserva da brapi). Linhas [epoch, abertura, máxima, mínima, fechamento, volume]. */
export async function yfCandles(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const r = await fetch(`${base()}/candles?symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `serviço yfinance respondeu ${r.status}`);
  return parseYfCandles(body);
}

export function parseYfCandles(body: any): Candle[] {
  const rows: unknown[] = Array.isArray(body?.candles) ? body.candles : [];
  const out: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [time, open, high, low, close, volume] = row.map(Number);
    if ([time, open, high, low, close].some((n) => !Number.isFinite(n)) || open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
    out.push({ time, open, high, low, close, volume: Number.isFinite(volume) && volume >= 0 ? volume : 0 });
  }
  out.sort((a, b) => a.time - b.time);
  if (!out.length) throw new Error('o yfinance não trouxe candles deste papel');
  return out;
}
