/** Junta os dados do resumo diário e envia. */
import { pool } from './db';
import { assess } from './health';
import { readBeats } from './heartbeat';
import { lastSessionEnd } from './market';
import { loadPositions } from './portfolio-store';
import { equity, robotLabel } from './robot';
import { listRobots } from './robot-store';
import { readScan } from './scan-store';
import { brDate, summaryDue, summaryText } from './summary';

export async function buildSummary(userId: number, nowS = Date.now() / 1000): Promise<string> {
  const positions = await loadPositions(userId);
  const tabs: string[] = (await pool.query(`SELECT DISTINCT symbol FROM profiles WHERE user_id=$1 AND market='b3'`, [userId])).rows.map((r) => r.symbol);
  const mine = new Set([...tabs, ...positions.filter((p) => p.market === 'b3').map((p) => p.symbol)].filter((s) => !s.startsWith('^')));
  const scan = await readScan();
  const robots = (await listRobots(userId)).filter((r) => r.status === 'running');
  return summaryText({
    now: nowS, positions,
    scanDay: scan.day,
    // o arquivo da B3 é datado à 00:00 de Brasília do próprio pregão
    scanLate: scan.day != null && scan.day < lastSessionEnd(nowS) - 86400,
    signals: scan.items.filter((i) => mine.has(i.symbol)),
    watched: mine.size,
    robots: robots.map((r) => ({
      symbol: r.symbol, timeframe: r.timeframe, label: robotLabel(r),
      resultPct: (equity(r.state) / r.capital - 1) * 100, trades: r.state.trades.length, open: !!r.state.position,
    })),
    problems: assess(await readBeats(), nowS * 1000, nowS * 1000).map((p) => p.label),
  });
}

/**
 * Uma vez por dia de pregão, para quem tem Telegram e deixou o resumo ligado. O registro em signal_sent impede repetir.
 * Lança erro se algum envio falhar (e libera o registro, para tentar de novo).
 */
export async function sendSummaries(send: (chatId: string, text: string) => Promise<boolean>, nowS = Date.now() / 1000) {
  if (!summaryDue(nowS)) return;
  const users = (await pool.query('SELECT id, telegram_chat_id FROM users WHERE telegram_chat_id IS NOT NULL AND daily_summary')).rows;
  const key = `resumo|${brDate(nowS)}`;
  let failed = 0;
  for (const u of users) {
    if (!(await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, key])).rowCount) continue;
    const sent = await buildSummary(u.id, nowS).then((text) => send(u.telegram_chat_id, text))
      .catch((e) => { console.error('resumo', u.id, e.message); return false; });
    if (!sent) { failed++; await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key=$2', [u.id, key]); }
  }
  if (failed) throw new Error(`resumo diário não enviado a ${failed} usuário(s)`);
}
