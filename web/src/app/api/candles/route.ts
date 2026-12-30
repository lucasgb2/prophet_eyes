import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
import { getCandles } from '@/lib/candles';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';
import { marketOf, validSymbol } from '@/lib/markets';
import { envOf } from '@/lib/binance';
import { SourceError, errText, parseMode } from '@/lib/sources';

/** O corpo é a lista de candles; de onde vieram vai nos cabeçalhos x-source, x-synced-at, x-cache-stale e x-tried. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') ?? '').toUpperCase();
  const tf = sp.get('tf') as Timeframe;
  const market = marketOf(sp.get('market'));
  if (!market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(tf)) return NextResponse.json({ error: 'parâmetros inválidos' }, { status: 400 });
  try {
    const r = await getCandles(symbol, tf, market, envOf(sp.get('env')), parseMode(sp.get('src')));
    return NextResponse.json(r.candles, { headers: {
      'x-cache-stale': String(r.stale), 'x-source': r.source,
      'x-synced-at': r.syncedAt == null ? '' : String(Math.round(r.syncedAt)),
      'x-tried': encodeURIComponent(JSON.stringify(r.tried)),
    } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof SourceError ? e.message : errText(e), tried: e instanceof SourceError ? e.attempts : [] }, { status: 502 });
  }
}
