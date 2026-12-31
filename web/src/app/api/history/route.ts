import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { historyOf } from '@/lib/b3-daily';
import { validSymbol } from '@/lib/markets';
import { ensureSchema } from '@/lib/schema';

export const dynamic = 'force-dynamic';

/** O que há do diário oficial da B3 para um papel, e se ele mudou de código. Quem carrega os arquivos é o worker. */
export async function GET(req: Request) {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  const symbol = (new URL(req.url).searchParams.get('symbol') ?? '').toUpperCase();
  if (!validSymbol('b3', symbol)) return NextResponse.json({ error: 'parâmetros inválidos' }, { status: 400 });
  await ensureSchema();
  return NextResponse.json(await historyOf(symbol));
}
