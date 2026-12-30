import { NextResponse } from 'next/server';
import { marketOf, validSymbol } from '@/lib/markets';
import { envOf } from '@/lib/binance';
import { liveQuote } from '@/lib/quote';
import { SourceError, errText, parseMode } from '@/lib/sources';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') ?? '').toUpperCase();
  const market = marketOf(sp.get('market'));
  if (!market || !validSymbol(market, symbol)) return NextResponse.json({ error: 'parâmetros inválidos' }, { status: 400 });
  try {
    return NextResponse.json(await liveQuote(market, symbol, envOf(sp.get('env')), parseMode(sp.get('src'))));
  } catch (e) {
    return NextResponse.json({ error: e instanceof SourceError ? e.message : errText(e), tried: e instanceof SourceError ? e.attempts : [] }, { status: 502 });
  }
}
