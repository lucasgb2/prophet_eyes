import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { validateStrategy } from '@/lib/strategy';
import { createStrategy, deleteStrategy, listStrategies, MAX_STRATEGIES, updateStrategy } from '@/lib/strategy-store';

export const dynamic = 'force-dynamic';

const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const nameOf = (x: unknown) => (typeof x === 'string' && x.trim().length >= 1 && x.trim().length <= 60 ? x.trim() : null);

/** Estratégias do usuário, com os últimos testes e avisos de cada uma. `telegram`: se há chat cadastrado. */
export const GET = wrap(async (_req, uid) => {
  const chat = (await pool.query('SELECT telegram_chat_id FROM users WHERE id=$1', [uid])).rows[0]?.telegram_chat_id;
  return NextResponse.json({ ...(await listStrategies(uid)), telegram: !!chat, max: MAX_STRATEGIES });
});

export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const name = nameOf(b.name), v = validateStrategy(b.def);
  if (!name) return bad('dê um nome de até 60 letras');
  if (!v.ok) return bad(v.error);
  const id = await createStrategy(uid, name, v.value);
  return id ? NextResponse.json({ ok: true, id }) : bad(`Você já tem ${MAX_STRATEGIES} estratégias: exclua alguma.`);
});

export const PUT = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const name = nameOf(b.name), v = validateStrategy(b.def);
  if (!Number.isInteger(b.id)) return bad('estratégia inválida');
  if (!name) return bad('dê um nome de até 60 letras');
  if (!v.ok) return bad(v.error);
  const r = await updateStrategy(uid, b.id, name, v.value);
  return r.ok ? NextResponse.json({ ok: true, alertsOff: r.alertsOff }) : bad('estratégia não encontrada', 404);
});

export const DELETE = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return bad('estratégia inválida');
  return (await deleteStrategy(uid, id)) ? NextResponse.json({ ok: true }) : bad('estratégia não encontrada', 404);
});
