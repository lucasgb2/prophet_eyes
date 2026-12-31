import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { testChart, TestError } from '@/lib/strategy-store';

export const dynamic = 'force-dynamic';

/** Candles e operações de um papel de um teste guardado, para o gráfico. */
export async function GET(req: Request) {
  try {
    const uid = await requireUser();
    await ensureSchema();
    const sp = new URL(req.url).searchParams, test = Number(sp.get('test')), symbol = (sp.get('symbol') ?? '').toUpperCase();
    if (!Number.isInteger(test)) return NextResponse.json({ error: 'teste inválido' }, { status: 400 });
    return NextResponse.json(await testChart(uid, test, symbol));
  } catch (e) {
    if (e instanceof Response) return e;
    if (e instanceof TestError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
