import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { parseSnaps } from '@/lib/rtd';
import { saveSnaps } from '@/lib/rtd-store';

export const dynamic = 'force-dynamic';

const MAX_BODY = 64 * 1024;
const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Recebe as cotações da ponte do Profit (bridge/). Não usa a sessão do navegador: autentica por um token
 * próprio (BRIDGE_TOKEN), que só esta rota aceita. Sem o token configurado, a rota fica desligada.
 */
export async function POST(req: Request) {
  const token = process.env.BRIDGE_TOKEN ?? '';
  if (token.length < 24) return NextResponse.json({ error: 'ponte desligada' }, { status: 503 });
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!timingSafeEqual(digest(given), digest(token))) return NextResponse.json({ error: 'token inválido' }, { status: 401 });

  const text = await req.text();
  if (text.length > MAX_BODY) return NextResponse.json({ error: 'corpo grande demais' }, { status: 413 });
  let parsed;
  try { parsed = parseSnaps(JSON.parse(text)); }
  catch (e: any) { return NextResponse.json({ error: e?.message ?? 'corpo inválido' }, { status: 400 }); }

  try {
    const { minutes } = await saveSnaps(parsed.snaps, Date.now() / 1000);
    return NextResponse.json({ ok: true, saved: parsed.snaps.length, rejected: parsed.rejected, minutes });
  } catch (e: any) {
    console.error('ingest/quotes', e?.message);
    return NextResponse.json({ error: 'erro ao gravar' }, { status: 500 });
  }
}
