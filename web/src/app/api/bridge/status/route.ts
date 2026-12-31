import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { bridgeStatus } from '@/lib/rtd-store';

export const dynamic = 'force-dynamic';

/** Estado da ponte do Profit: está enviando? o que chegou hoje? */
export async function GET() {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  return NextResponse.json(await bridgeStatus());
}
