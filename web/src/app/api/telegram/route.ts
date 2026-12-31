import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { buildSummary } from '@/lib/summary-store';
import { botName, botToken, telegram } from '@/lib/telegram';

export const dynamic = 'force-dynamic';
const wrap = (fn: (req: Request) => Promise<Response>) => async (req: Request) => {
  try { return await fn(req); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const user = async (uid: number) => (await pool.query('SELECT telegram_chat_id, daily_summary FROM users WHERE id=$1', [uid])).rows[0];

export const GET = wrap(async () => {
  const uid = await requireUser();
  await ensureSchema();
  return NextResponse.json({ daily: !!(await user(uid))?.daily_summary, configured: !!botToken(), bot: await botName() });
});

export const PUT = wrap(async (req) => {
  const uid = await requireUser();
  const b = await req.json().catch(() => ({}));
  await ensureSchema();
  await pool.query('UPDATE users SET daily_summary=$1 WHERE id=$2', [b.daily === true, uid]);
  return NextResponse.json({ ok: true });
});

/** Envia agora uma mensagem de teste ou o resumo, para o chat já salvo. */
export const POST = wrap(async (req) => {
  const uid = await requireUser();
  const b = await req.json().catch(() => ({}));
  await ensureSchema();
  if (!botToken()) return fail('O servidor não tem o token do bot (TELEGRAM_BOT_TOKEN no .env).', 503);
  const chat = (await user(uid))?.telegram_chat_id;
  if (!chat) return fail('Salve o seu chat_id primeiro.');
  const text = b.what === 'summary' ? await buildSummary(uid) : '✅ Prophet: o Telegram está funcionando.';
  if (!(await telegram(chat, text).catch(() => false)))
    return fail('Não foi enviado. Confira o chat_id e se você mandou /start para o bot.', 502);
  return NextResponse.json({ ok: true });
});
