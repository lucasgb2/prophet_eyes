import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { loadPositions } from '@/lib/portfolio-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const uid = await requireUser();
    await ensureSchema();
    return NextResponse.json(await loadPositions(uid));
  } catch (e) { if (e instanceof Response) return e; throw e; }
}
