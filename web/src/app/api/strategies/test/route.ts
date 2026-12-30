import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { envOf } from '@/lib/binance';
import { marketOf, validSymbol } from '@/lib/markets';
import { TIMEFRAMES } from '@/lib/types';
import { getTestResult, runStrategyTest, TestError } from '@/lib/strategy-store';

export const dynamic = 'force-dynamic';

const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Teste guardado (para reabrir um resultado antigo). */
export const GET = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  const t = Number.isInteger(id) ? await getTestResult(uid, id) : null;
  return t ? NextResponse.json(t) : bad('teste não encontrado', 404);
});

/** Testa a estratégia no histórico (um papel e timeframe, ou as ações líquidas da B3 no diário) e guarda o resultado. */
export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  if (!Number.isInteger(b.id)) return bad('estratégia inválida');
  const mode = b.mode === 'universe' ? 'universe' : 'symbol';
  const market = marketOf(b.market), symbol = String(b.symbol ?? '').toUpperCase();
  if (mode === 'symbol' && (!market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(b.timeframe))) return bad('papel ou timeframe inválido');
  try {
    const out = await runStrategyTest(uid, b.id, { mode, market: market ?? 'b3', symbol, timeframe: mode === 'universe' ? '1d' : b.timeframe, env: envOf(b.env) });
    return NextResponse.json(out);
  } catch (e) {
    if (e instanceof TestError) return bad(e.message, e.status);
    console.error('teste de estratégia', e);
    return bad(`o teste falhou: ${(e as Error).message}`, 500);
  }
});
