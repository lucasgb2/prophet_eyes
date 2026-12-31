import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { getRobot, robotCandles } from '@/lib/robot-store';

export const dynamic = 'force-dynamic';

/** Candles já guardados do papel de um robô, para o gráfico das operações. Não consulta a brapi nem a Binance. */
export async function GET(req: Request) {
  try {
    const uid = await requireUser();
    await ensureSchema();
    const id = Number(new URL(req.url).searchParams.get('id'));
    const robot = Number.isInteger(id) ? await getRobot(uid, id) : null;
    if (!robot) return NextResponse.json({ error: 'robô não encontrado' }, { status: 404 });
    return NextResponse.json({ robot, candles: await robotCandles(robot) });
  } catch (e) { if (e instanceof Response) return e; throw e; }
}
