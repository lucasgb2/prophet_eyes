import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { bridgeBrief } from '@/lib/rtd-store';
import { readSourceHealth } from '@/lib/source-health';
import { buildStatuses } from '@/lib/sources';

export const dynamic = 'force-dynamic';

/** Estado de cada fonte de dados (Profit, yfinance, brapi e, se pedido, Binance) para a barra de status. */
export async function GET(req: Request) {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  const withBinance = new URL(req.url).searchParams.get('market') === 'binance';
  const now = Date.now() / 1000;
  try {
    const [bridge, health] = await Promise.all([bridgeBrief(now), readSourceHealth()]);
    return NextResponse.json({ now, sources: buildStatuses(bridge, health, now, withBinance) });
  } catch {
    return NextResponse.json({ error: 'banco indisponível: não deu para ler o estado das fontes' }, { status: 502 });
  }
}
