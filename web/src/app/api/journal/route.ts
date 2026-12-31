import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ensureSchema } from '@/lib/schema';
import { marketOf, validSymbol } from '@/lib/markets';
import { listEntries, refreshJournal } from '@/lib/journal-store';

export const dynamic = 'force-dynamic';

const MAX_ENTRIES = 500;
const wrap = (fn: (req: Request, uid: number) => Promise<Response>) => async (req: Request) => {
  try { const uid = await requireUser(); await ensureSchema(); return await fn(req, uid); } catch (e) { if (e instanceof Response) return e; throw e; }
};
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
const pos = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const now = () => Math.floor(Date.now() / 1000);

export const GET = wrap(async (_req, uid) => {
  await refreshJournal(uid).catch((e) => console.error('diário', e));
  return NextResponse.json(await listEntries(uid));
});

export const POST = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  const market = marketOf(b.market), symbol = String(b.symbol ?? '').toUpperCase();
  if (!market || !validSymbol(market, symbol)) return bad('papel inválido');
  const stopGain = b.stopGain == null ? null : b.stopGain;
  if (stopGain != null && !pos(stopGain)) return bad('stop gain inválido');
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null;
  const count = (await pool.query('SELECT count(*)::int AS n FROM journal WHERE user_id=$1', [uid])).rows[0].n;
  if (count >= MAX_ENTRIES) return bad(`O diário chegou a ${MAX_ENTRIES} registros: exclua alguns.`);

  // o teste de mesa foi substituído pelo robô: só entram operações reais (os registros de teste antigos continuam sendo acompanhados)
  if (b.kind !== 'real') return bad('só dá para registrar operações reais');
  if (!pos(b.qty) || !pos(b.entryPrice)) return bad('informe quantidade e preço de entrada');
  if (b.stopLoss != null && !pos(b.stopLoss)) return bad('stop loss inválido');
  const setup = typeof b.setup === 'string' && b.setup.trim() ? b.setup.trim().toLowerCase().slice(0, 40) : null;
  await pool.query(
    `INSERT INTO journal(user_id,kind,market,symbol,status,qty,entry_price,entry_time,stop_loss,initial_stop,stop_gain,note,setup) VALUES ($1,'real',$2,$3,'open',$4,$5,$6,$7::float8,$7::float8,$8,$9,$10)`,
    [uid, market, symbol, b.qty, b.entryPrice, pos(b.entryTime) ? b.entryTime : now(), b.stopLoss ?? null, stopGain, note, setup]);
  return NextResponse.json({ ok: true });
});

/** Numa operação real aberta: encerra (com o preço em que foi de fato vendida) ou muda os stops. */
export const PATCH = wrap(async (req, uid) => {
  const b = await req.json().catch(() => ({}));
  if (!Number.isInteger(b.id)) return bad('registro inválido');
  if (b.exitPrice === undefined && (b.stopLoss !== undefined || b.stopGain !== undefined)) {
    const stopLoss = b.stopLoss ?? null, stopGain = b.stopGain ?? null; // null apaga
    if (stopLoss != null && !pos(stopLoss)) return bad('stop loss inválido');
    if (stopGain != null && !pos(stopGain)) return bad('stop gain inválido');
    if (stopLoss != null && stopGain != null && stopGain <= stopLoss) return bad('o stop gain precisa ficar acima do stop loss');
    const u = await pool.query(// o stop inicial fica guardado para o relatório de desempenho; afastar ou apagar o stop fica marcado
      `UPDATE journal SET stop_loss=$3::float8, stop_gain=$4,
              initial_stop = COALESCE(initial_stop, $3::float8),
              stop_late = stop_late OR (initial_stop IS NULL AND $3::float8 IS NOT NULL),
              stop_widened = stop_widened OR (stop_loss IS NOT NULL AND ($3::float8 IS NULL OR $3::float8 < stop_loss))
        WHERE id=$1 AND user_id=$2 AND kind='real' AND status='open'`, [b.id, uid, stopLoss, stopGain]);
    return u.rowCount ? NextResponse.json({ ok: true }) : bad('registro não encontrado');
  }
  if (!pos(b.exitPrice)) return bad('informe o preço de saída');
  const r = await pool.query(
    `UPDATE journal SET status='closed', exit_price=$3, exit_time=$4, reason='encerrada por você' WHERE id=$1 AND user_id=$2 AND kind='real' AND status='open'`,
    [b.id, uid, b.exitPrice, pos(b.exitTime) ? b.exitTime : now()]);
  return r.rowCount ? NextResponse.json({ ok: true }) : bad('registro não encontrado');
});

export const DELETE = wrap(async (req, uid) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isInteger(id)) return bad('registro inválido');
  await pool.query('DELETE FROM journal WHERE id=$1 AND user_id=$2', [id, uid]);
  return NextResponse.json({ ok: true });
});
