import { pool } from './db';
import { liveQuote } from './quote';
import { isTradingDay, marketOpen } from './market';
import { hitKey, hitOf, hitText, type Position } from './portfolio';

type Row = Position & { userId: number };

/** Compras reais abertas (de um usuário, ou de todos) com a cotação de agora; guarda o último preço no diário. */
export async function loadPositions(userId?: number, only: (p: Row) => boolean = () => true): Promise<Row[]> {
  const { rows } = await pool.query(
    `SELECT id, user_id AS "userId", market, symbol, qty, entry_price AS "entryPrice", entry_time AS "entryTime",
            stop_loss AS "stopLoss", stop_gain AS "stopGain"
       FROM journal WHERE kind='real' AND status='open' AND ($1::int IS NULL OR user_id=$1) ORDER BY symbol, entry_time`, [userId ?? null]);
  const list = (rows as Row[]).filter(only);
  const prices = new Map<string, Promise<number | null>>();
  return Promise.all(list.map(async (p) => {
    const key = `${p.market}|${p.symbol}`;
    if (!prices.has(key)) prices.set(key, liveQuote(p.market, p.symbol).then((q) => q.price).catch((e) => { console.error('cotação', key, e.message); return null; }));
    const price = await prices.get(key)!;
    if (price != null) await pool.query('UPDATE journal SET last_price=$2 WHERE id=$1', [p.id, price]);
    return { ...p, price };
  }));
}

/**
 * Avisa pelo Telegram quem bateu no stop loss ou no stop gain. B3 só durante o pregão (fora dele o preço não muda).
 * Lança erro se nenhuma cotação veio, para o vigia perceber que o alerta está cego.
 */
export async function checkStops(send: (chatId: string, text: string) => Promise<boolean>, nowS = Date.now() / 1000) {
  const open = isTradingDay(nowS) && marketOpen(nowS);
  const list = await loadPositions(undefined, (p) => (p.stopLoss != null || p.stopGain != null) && (p.market !== 'b3' || open));
  if (list.length && list.every((p) => p.price == null)) throw new Error('nenhuma cotação disponível para conferir os stops');
  for (const p of list) {
    const hit = hitOf(p);
    if (!hit) continue;
    const chat = (await pool.query('SELECT telegram_chat_id FROM users WHERE id=$1', [p.userId])).rows[0]?.telegram_chat_id;
    if (!chat) continue;
    const key = hitKey(p, hit, nowS * 1000);
    if (!(await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [p.userId, key])).rowCount) continue;
    const t = hitText(p, hit);
    if (!(await send(chat, `${t.title}\n${t.body}`).catch(() => false))) await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key=$2', [p.userId, key]);
  }
}
