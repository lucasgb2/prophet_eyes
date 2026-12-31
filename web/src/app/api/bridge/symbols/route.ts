import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { bridgeSync } from '@/lib/rtd-store';

export const dynamic = 'force-dynamic';

/** Papéis em sincronia com o Profit (a lista de RTD dele) e o estado da ponte: é o destaque das abas e da busca. */
export async function GET() {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  const { bridge, symbols } = await bridgeSync();
  return NextResponse.json({ bridge, symbols });
}
