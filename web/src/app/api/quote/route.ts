import { NextResponse } from 'next/server';
import { marketOf, validSymbol } from '@/lib/markets';
import { envOf } from '@/lib/binance';
import { liveQuote } from '@/lib/quote';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') ?? '').toUpperCase();
  const market = marketOf(sp.get('market'));
  if (!market || !validSymbol(market, symbol)) return NextResponse.json({ error: 'parâmetros inválidos' }, { status: 400 });
  try {
    return NextResponse.json(await liveQuote(market, symbol, envOf(sp.get('env'))));
  } catch {
    return NextResponse.json({ error: 'serviço de cotação indisponível' }, { status: 502 });
  }
}
