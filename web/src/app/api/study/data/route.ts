import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { bridgeBrief } from '@/lib/rtd-store';
import { brDayOf, closeOf, coverage, lastClosedDay, latestChecks, runDataCheck } from '@/lib/data-check-store';

export const dynamic = 'force-dynamic';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** O que a ponte do Profit já gravou e o resultado da conferência diária (aba Estudos). */
export async function GET() {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  try {
    const [cover, checks, bridge] = await Promise.all([coverage(), latestChecks(), bridgeBrief()]);
    const now = Date.now() / 1000;
    return NextResponse.json({ now, bridgeConnected: bridge.connected, suggestedDay: lastClosedDay(now), today: brDayOf(now), coverage: cover, checks });
  } catch { return NextResponse.json({ error: 'banco indisponível' }, { status: 502 }); }
}

/** "Conferir agora": roda a conferência de um dia (padrão: o último pregão fechado). Regrava o resultado do dia. */
export async function POST(req: Request) {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  const body = await req.json().catch(() => ({}));
  const nowS = Date.now() / 1000, today = brDayOf(nowS);
  const day = typeof body?.day === 'string' ? body.day : lastClosedDay(nowS);
  if (!DAY_RE.test(day) || Number.isNaN(Date.parse(day)) || day > today || day < brDayOf(nowS - 30 * 86400)) {
    return NextResponse.json({ error: 'informe um dia (AAAA-MM-DD) de hoje até 30 dias atrás' }, { status: 400 });
  }
  if (nowS < closeOf(day)) return NextResponse.json({ error: `o pregão de ${day.split('-').reverse().join('/')} ainda não fechou: a conferência só vale depois das 18:50` }, { status: 409 });
  try { return NextResponse.json({ day, results: await runDataCheck(day, nowS) }); }
  catch (e) { return NextResponse.json({ error: `a conferência falhou: ${(e as Error).message}` }, { status: 502 }); }
}
