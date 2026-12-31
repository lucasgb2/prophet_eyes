import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { marketOf, validSymbol } from '@/lib/markets';
import { TIMEFRAMES } from '@/lib/types';
import { createAlert, deleteAlert, setAlertActive } from '@/lib/strategy-store';

export const dynamic = 'force-dynamic';

const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
/** `needsConfirm`: o teste não aprovou, e a tela pergunta antes de ligar. */
const refused = ({ ok: _ok, status, ...body }: { ok: false; error: string; status: number }) => NextResponse.json(body, { status });

/**
 * Liga o aviso no Telegram de uma estratégia num papel e timeframe. Só com teste das regras atuais, nas ações líquidas da
 * B3 ou no próprio papel; teste reprovado ou inconclusivo pede `force: true` (a tela confirma com o usuário). O aviso
 * nunca envia ordens.
 */
export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const market = marketOf(b.market), symbol = String(b.symbol ?? '').toUpperCase();
  if (!Number.isInteger(b.strategyId) || !market || !validSymbol(market, symbol) || !TIMEFRAMES.includes(b.timeframe)) return bad('estratégia, papel ou timeframe inválido');
  const r = await createAlert(uid, b.strategyId, market, symbol, b.timeframe, b.force === true);
  return r.ok ? NextResponse.json({ ok: true, id: r.id }) : refused(r);
});

/** Liga ou desliga um aviso. */
export const PATCH = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  if (!Number.isInteger(b.id) || typeof b.active !== 'boolean') return bad('aviso inválido');
  const r = await setAlertActive(uid, b.id, b.active, b.force === true);
  return r.ok ? NextResponse.json({ ok: true }) : refused(r);
});

export const DELETE = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return bad('aviso inválido');
  return (await deleteAlert(uid, id)) ? NextResponse.json({ ok: true }) : bad('aviso não encontrado', 404);
});
