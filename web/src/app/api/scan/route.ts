import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { readScan } from '@/lib/scan-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  await ensureSchema();
  return NextResponse.json(await readScan());
}
