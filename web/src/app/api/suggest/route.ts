import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
import { getCandles } from '@/lib/candles';
import { suggestIndicators } from '@/lib/suggest';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';
import { marketOf, validSymbol } from '@/lib/markets';
import { envOf } from '@/lib/binance';
import { errText, parseMode } from '@/lib/sources';

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') ?? '').toUpperCase();
  const tf = sp.get('tf') as Timeframe;
  const market = marketOf(sp.get('market'));
  if (!market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(tf)) return NextResponse.json({ error: 'parâmetros inválidos' }, { status: 400 });
  try { return NextResponse.json(suggestIndicators((await getCandles(symbol, tf, market, envOf(sp.get('env')), parseMode(sp.get('src')))).candles)); }
  catch (e) { return NextResponse.json({ error: errText(e) }, { status: 502 }); }
}
