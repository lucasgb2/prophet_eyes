import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { validateStrategy } from '@/lib/strategy';
import { createStrategy, deleteStrategy, liquidStocks, listStrategies, MAX_STRATEGIES, restoreTemplate, universeSpan, updateStrategy, type Draft } from '@/lib/strategy-store';

export const dynamic = 'force-dynamic';

const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Nome, ideia (opcional) e regras vindos da tela, ou o que está errado. */
function draftOf(b: any): Draft | string {
  const name = typeof b.name === 'string' ? b.name.trim() : '', note = typeof b.note === 'string' ? b.note.trim() : '';
  if (!name || name.length > 60) return 'dê um nome de até 60 letras';
  if (note.length > 600) return 'a ideia pode ter até 600 letras';
  const v = validateStrategy(b.def);
  return v.ok ? { name, note: note || null, def: v.value } : v.error;
}

/** A biblioteca: estratégias com o último teste de cada base, avisos e robôs. `liquid`: ações mais negociadas do mês; `span`: período do diário da B3. */
export const GET = wrap(async (_req, uid) => {
  const [list, liquid, span, user] = await Promise.all([listStrategies(uid), liquidStocks(), universeSpan(), pool.query('SELECT telegram_chat_id FROM users WHERE id=$1', [uid])]);
  return NextResponse.json({ ...list, liquid, span, telegram: !!user.rows[0]?.telegram_chat_id, max: MAX_STRATEGIES });
});

/** Cria uma estratégia do usuário, ou traz de volta uma pronta (`template`). */
export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const d = typeof b.template === 'string' ? null : draftOf(b);
  if (typeof d === 'string') return bad(d);
  const r = d ? await createStrategy(uid, d) : await restoreTemplate(uid, b.template);
  return r.ok ? NextResponse.json({ ok: true, id: r.id }) : bad(r.error, r.status);
});

export const PUT = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  if (!Number.isInteger(b.id)) return bad('estratégia inválida');
  const d = draftOf(b);
  if (typeof d === 'string') return bad(d);
  const r = await updateStrategy(uid, b.id, d);
  return r.ok ? NextResponse.json({ ok: true, alertsOff: r.alertsOff }) : bad(r.error, r.status);
});

export const DELETE = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return bad('estratégia inválida');
  return (await deleteStrategy(uid, id)) ? NextResponse.json({ ok: true }) : bad('estratégia não encontrada', 404);
});
