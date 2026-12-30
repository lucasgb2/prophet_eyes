import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { marketOf, validSymbol } from '@/lib/markets';
import { ensureSchema } from '@/lib/schema';
import { testData } from '@/lib/strategy-store';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** Quanto histórico há de um papel para testar uma estratégia nele. */
export async function GET(req: Request) {
  try {
    await requireUser();
    await ensureSchema();
    const sp = new URL(req.url).searchParams, market = marketOf(sp.get('market')), symbol = (sp.get('symbol') ?? '').toUpperCase(), tf = sp.get('timeframe') as Timeframe;
    if (!market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(tf)) return NextResponse.json({ error: 'papel ou timeframe inválido' }, { status: 400 });
    return NextResponse.json(await testData(symbol, tf, market));
  } catch (e) { if (e instanceof Response) return e; throw e; }
}
