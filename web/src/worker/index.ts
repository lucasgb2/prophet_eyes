import { pool } from '../lib/db';
import { getCandles } from '../lib/candles';
import { rsi } from '../lib/indicators';
import { NEWS_EVERY_MS, syncNews } from '../lib/news/collect';
import { pendingNews } from '../lib/news/alerts';
import { refreshJournal } from '../lib/journal-store';
import { robotLabel } from '../lib/robot';
import { runRobots } from '../lib/robot-store';
import { runStrategyAlerts } from '../lib/strategy-store';
import { checkStops } from '../lib/portfolio-store';
import { sendSummaries } from '../lib/summary-store';
import { pendingDays, runDataCheck, sendDataAlerts } from '../lib/data-check-store';
import { fmtPrice } from '../lib/markets';
import { alertKey, dedupeByTitle, groupMessage } from '../lib/news/alert-text';
import { latestSignals, signalBody, signalKey, signalTitle } from '../lib/signal-watch';
import { ensureSchema } from '../lib/schema';
import { telegram } from '../lib/telegram';
import { beat } from '../lib/heartbeat';
import { saveIntraday } from '../lib/intraday-store';
import { setScanStatus, updateScan } from '../lib/scan-store';
import type { TaskName } from '../lib/health';
import type { Timeframe } from '../lib/types';
import type { MarketId } from '../lib/markets';

const INTERVAL_MS = 60_000;
const COOLDOWN_MS = 60 * 60_000; // não repete o mesmo alerta em menos de 1h

async function tick() {
  await ensureSchema();
  const { rows } = await pool.query(`
    SELECT a.*, u.telegram_chat_id FROM alerts a JOIN users u ON u.id=a.user_id
    WHERE a.active AND u.telegram_chat_id IS NOT NULL
      AND (a.last_fired_at IS NULL OR a.last_fired_at < now() - $1 * interval '1 millisecond')`, [COOLDOWN_MS]);
  for (const a of rows) {
    try {
      const { candles } = await getCandles(a.symbol, a.timeframe as Timeframe, a.market as MarketId);
      const last = candles.at(-1);
      if (!last) continue;
      const r = rsi(candles.map((c) => c.close)).at(-1);
      const fired =
        (a.kind === 'price_above' && last.close > a.value) ||
        (a.kind === 'price_below' && last.close < a.value) ||
        (a.kind === 'rsi_above' && r != null && r > a.value) ||
        (a.kind === 'rsi_below' && r != null && r < a.value);
      if (!fired) continue;
      await telegram(a.telegram_chat_id, `🔔 ${a.symbol} (${a.market === 'b3' ? '' : a.market + ' · '}${a.timeframe}): ${a.kind.replace('_', ' ')} ${a.value}\nÚltimo: ${last.close.toFixed(2)}${r != null ? ` · RSI ${r.toFixed(1)}` : ''}`);
      await pool.query('UPDATE alerts SET last_fired_at=now() WHERE id=$1', [a.id]);
    } catch (e) { console.error('alerta', a.id, e); }
  }
}

/**
 * Sino de sinais: para cada usuário com Telegram e o sino ligado, confere o último candle de cada aba
 * e manda uma mensagem com os indicadores que deram sinal. O registro em signal_sent é o que impede repetir.
 */
async function signalTick() {
  await ensureSchema();
  const users = (await pool.query(`SELECT id, telegram_chat_id FROM users WHERE telegram_chat_id IS NOT NULL AND signal_bell`)).rows;
  const cache = new Map<string, Awaited<ReturnType<typeof getCandles>>['candles'] | null>();
  for (const u of users) {
    const tabs = (await pool.query('SELECT DISTINCT market, symbol, timeframe FROM profiles WHERE user_id=$1', [u.id])).rows;
    for (const t of tabs) {
      const ck = `${t.market}|${t.symbol}|${t.timeframe}`;
      if (!cache.has(ck)) cache.set(ck, await getCandles(t.symbol, t.timeframe as Timeframe, t.market as MarketId).then((r) => r.candles).catch((e) => { console.error('sinal', ck, (e as Error).message); return null; }));
      const candles = cache.get(ck);
      if (!candles?.length) continue;
      try {
        const fresh = [], keys: string[] = [];
        for (const f of latestSignals(candles, t.timeframe as Timeframe)) {
          const key = signalKey(ck, f);
          if (!(await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, key])).rowCount) continue; // já avisado
          fresh.push(f); keys.push(key);
        }
        if (!fresh.length) continue;
        const sent = await telegram(u.telegram_chat_id, `${signalTitle(t.symbol, t.timeframe, fresh)}${t.market === 'b3' ? '' : ` (${t.market})`}\n${signalBody(fresh)}`).catch(() => false);
        if (!sent) await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key = ANY($2)', [u.id, keys]); // tenta de novo no próximo ciclo
      } catch (e) { console.error('sinal', u.id, ck, e); }
    }
  }
  await pool.query("DELETE FROM signal_sent WHERE sent_at < now() - interval '30 days'");
}

const SYNC_MS = 5 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Mantém o histórico próprio: para os papéis das abas e dos alertas ativos, sincroniza o timeframe em uso e o diário (na B3, só o
 * pregão de hoje: o passado vem do arquivo oficial).
 * getCandles só chama a brapi quando precisa (mercado aberto e cache velho, ou falta o fechamento do pregão),
 * então fora do pregão este laço quase não gera requisições.
 */
async function syncHistory() {
  await ensureSchema();
  const { rows } = await pool.query(`
    SELECT market, symbol, timeframe FROM profiles
    UNION SELECT market, symbol, timeframe FROM alerts WHERE active
    UNION SELECT market, symbol, '1d' FROM profiles
    UNION SELECT market, symbol, '1d' FROM alerts WHERE active`);
  const total = new Map<string, number>(), failed = new Map<string, number>(); // por mercado
  for (const r of rows) {
    total.set(r.market, (total.get(r.market) ?? 0) + 1);
    const fail = () => failed.set(r.market, (failed.get(r.market) ?? 0) + 1);
    // stale = a fonte falhou e só havia o que já estava guardado
    try { if ((await getCandles(r.symbol, r.timeframe as Timeframe, r.market as MarketId)).stale) fail(); }
    catch (e) { fail(); console.error('sync', r.market, r.symbol, r.timeframe, (e as Error).message); }
    await sleep(500); // não dispara tudo de uma vez na brapi
  }
  const down = [...total].filter(([m, n]) => failed.get(m) === n).map(([m]) => m);
  if (down.length) throw new Error(`nenhum candle atualizou em: ${down.join(', ')}`);
}

/** Só conta como funcionando quando a tarefa termina sem erro; o vigia reclama se isso parar de acontecer. */
const watched = (name: TaskName, fn: () => Promise<unknown>) => () => fn().then(() => beat(name)).catch((e) => console.error(name, e));

/** Coleta notícias do mercado e dos papéis das abas e alertas, para ir formando histórico. */
async function newsTick() {
  await ensureSchema();
  const { rows } = await pool.query(`SELECT market, symbol FROM profiles UNION SELECT market, symbol FROM alerts WHERE active UNION SELECT market, symbol FROM news_bells`);
  const targets = [{ market: 'b3', symbol: '' }, { market: 'binance', symbol: '' }, ...rows];
  for (const t of targets) {
    try { for (const e of await syncNews(t.market as MarketId, t.symbol)) console.error('notícias', t.market, t.symbol || 'geral', e); }
    catch (e) { console.error('notícias', t.market, t.symbol || 'geral', (e as Error).message); }
    await sleep(1000);
  }
}

/** Sino de notícias: manda pelo Telegram o que chegou de novo, uma mensagem por papel. */
async function newsBellTick() {
  await ensureSchema();
  const users = (await pool.query(`SELECT DISTINCT u.id, u.telegram_chat_id FROM users u JOIN news_bells b ON b.user_id=u.id WHERE u.telegram_chat_id IS NOT NULL`)).rows;
  for (const u of users) {
    try {
      // registra antes de enviar (é o que impede repetir); desfaz se o envio falhar
      const claimed = [];
      for (const n of await pendingNews(u.id)) {
        if ((await pool.query('INSERT INTO signal_sent(user_id,key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, alertKey(n)])).rowCount) claimed.push(n);
      }
      for (const symbol of new Set(claimed.map((n) => n.symbol))) {
        const mine = claimed.filter((n) => n.symbol === symbol);
        const sent = await telegram(u.telegram_chat_id, groupMessage(symbol, dedupeByTitle(mine))).catch(() => false);
        if (!sent) await pool.query('DELETE FROM signal_sent WHERE user_id=$1 AND key = ANY($2)', [u.id, mine.map(alertKey)]);
      }
    } catch (e) { console.error('sino de notícias', u.id, e); }
  }
}

/** Diário oficial da B3: baixa os arquivos (na primeira vez, todos os anos: centenas de MB) e refaz a varredura quando há pregão novo. */
let scanBusy = false, scanRetryAt = 0;
async function scanTick() {
  if (scanBusy || Date.now() < scanRetryAt) return;
  scanBusy = true;
  try {
    await ensureSchema();
    await updateScan();
    await beat('varredura');
  } catch (e) {
    scanRetryAt = Date.now() + 3600_000; // a carga é grande: não repete a cada ciclo
    console.error('varredura (tenta de novo em 1 h):', (e as Error).message);
    await setScanStatus(null).catch(() => {});
  } finally { scanBusy = false; }
}

/** Candles de 5 minutos das ações mais negociadas: um pedido por papel e por pregão, depois que sai o arquivo da B3. */
let minutesBusy = false, minutesRetryAt = 0;
async function minutesTick() {
  if (minutesBusy || Date.now() < minutesRetryAt) return;
  minutesBusy = true;
  try {
    await ensureSchema();
    const r = await saveIntraday();
    if (r.tried) console.log(`5 minutos: ${r.saved} candles novos, ${r.papers - r.failed.length} de ${r.papers} papéis em dia${r.failed.length ? ` (faltam ${r.failed.join(' ')})` : ''}`);
    if (r.failed.length) minutesRetryAt = Date.now() + 3 * 3600_000;
    if (r.failed.length <= r.papers / 2) await beat('minutos'); // um ou outro papel sem dado não é a gravação parada
  } catch (e) {
    minutesRetryAt = Date.now() + 3600_000;
    console.error('5 minutos (tenta de novo em 1 h):', (e as Error).message);
  } finally { minutesBusy = false; }
}

console.log('worker iniciado');
setInterval(scanTick, 10 * 60_000);
scanTick();
setInterval(minutesTick, 5 * 60_000);
minutesTick();
setInterval(() => newsBellTick().catch(console.error), INTERVAL_MS);
newsBellTick().catch(console.error);
setInterval(() => newsTick().catch(console.error), NEWS_EVERY_MS + 5000); // um pouco depois do limite de 15 min
newsTick().catch(console.error);
const dataTick = watched('dados', syncHistory);
setInterval(dataTick, SYNC_MS);
dataTick();
const alertTick = watched('alertas', tick);
setInterval(alertTick, INTERVAL_MS);
alertTick();
const journalTick = watched('diario', () => ensureSchema().then(() => refreshJournal()));
setInterval(journalTick, INTERVAL_MS);
journalTick();
/** Alerta de stop: confere o preço das compras reais abertas. */
let stopBusy = false;
const stopTick = watched('stops', async () => {
  if (stopBusy) return;
  stopBusy = true;
  try { await ensureSchema(); await checkStops(telegram); } finally { stopBusy = false; }
});
setInterval(stopTick, INTERVAL_MS);
stopTick();
/** Resumo diário antes da abertura. */
let summaryBusy = false;
const summaryTick = watched('resumo', async () => {
  if (summaryBusy) return;
  summaryBusy = true;
  try { await ensureSchema(); await sendSummaries(telegram); } finally { summaryBusy = false; }
});
setInterval(summaryTick, INTERVAL_MS);
summaryTick();
/** Robôs de teste: avança e avisa compras e vendas simuladas pelo Telegram. */
let robotBusy = false;
async function robotTick() {
  if (robotBusy) return;
  robotBusy = true;
  try {
    await ensureSchema();
    await runRobots(async (userId, r, e) => {
      const chat = (await pool.query('SELECT telegram_chat_id FROM users WHERE id=$1', [userId])).rows[0]?.telegram_chat_id;
      if (!chat) return;
      const px = (n: number) => fmtPrice(r.market, r.symbol, n);
      const levels = e.type === 'buy' ? [e.stop != null && `stop ${px(e.stop)}`, e.target != null && `alvo ${px(e.target)}`].filter(Boolean).join(' · ') : '';
      const what = e.type === 'touch' ? `Tocou no stop loss (${px(e.stop)}). A regra vende no fechamento deste candle, mesmo que o preço volte.`
        : e.type === 'buy' ? `COMPRA simulada a ${px(e.price)}${levels && ` (${levels})`}`
        : `VENDA simulada a ${px(e.trade.exitPrice)} (${e.trade.reason}): ${e.trade.pct >= 0 ? '+' : ''}${e.trade.pct.toFixed(2).replace('.', ',')}%`;
      await telegram(chat, `🤖 Robô de teste · ${r.symbol} · ${r.timeframe} · ${robotLabel(r)}\n${what}\nSimulação: nenhuma ordem foi enviada.`);
    });
    await beat('robos');
  } catch (e) { console.error('robô', e); } finally { robotBusy = false; }
}
setInterval(robotTick, INTERVAL_MS);
robotTick();
/** Avisos de estratégia: procura sinal no último candle fechado dos papéis com aviso ligado e manda no Telegram. Só avisa, nunca envia ordens. */
let strategyBusy = false;
const strategyTick = watched('estrategias', async () => {
  if (strategyBusy) return;
  strategyBusy = true;
  try { await ensureSchema(); await runStrategyAlerts(telegram); } finally { strategyBusy = false; }
});
setInterval(strategyTick, INTERVAL_MS);
strategyTick();
/**
 * Conferência diária dos dados do Profit: depois do fechamento (18:50), compara o que a ponte gravou com o que o Profit
 * informa do dia, com o yfinance e com a brapi (só o cache dela). O resultado fica na aba Estudos e, se der "ruim", vai para o Telegram. Roda a cada 30 min,
 * mas só trabalha quando há um dia pendente; o batimento sai mesmo nos dias em que não há nada a fazer.
 */
let checkBusy = false;
const checkTick = watched('conferencia', async () => {
  if (checkBusy) return;
  checkBusy = true;
  try {
    await ensureSchema();
    for (const day of await pendingDays()) {
      const results = await runDataCheck(day);
      console.log('conferência', day, results.map((r) => `${r.symbol}=${r.verdict}`).join(' ') || '(nada a conferir)');
    }
    await sendDataAlerts(telegram); // só quando deu "ruim" (inclusive de uma conferência manual); sem repetir
  } finally { checkBusy = false; }
});
setInterval(checkTick, 30 * 60_000);
checkTick();
const bellTick = watched('sinais', signalTick);
setInterval(bellTick, INTERVAL_MS);
bellTick();
