/** Mantém o diário de todas as ações (tabela scan_daily) a partir dos arquivos da B3 e guarda o resultado da varredura. */
import { pool } from './db';
import { historyYears, readB3Zip } from './cotahist-import';
import { isTradingDay, lastSessionEnd } from './market';
import { MIN_CANDLES, MIN_FINANCIAL, parseScanLine, scanSymbol, type ScanItem, type ScanRow } from './scan';

const DAY = 86400;
const GAP_DAYS = 40; // parado há mais que isso: recarrega pelo arquivo anual em vez de dia a dia

export type ScanResult = {
  day: number | null; computedAt: number | null; status: string | null; scanned: number; items: ScanItem[];
};

async function save(rows: ScanRow[]) {
  for (let i = 0; i < rows.length; i += 5000) {
    const part = rows.slice(i, i + 5000), col = (k: keyof ScanRow) => part.map((r) => r[k]);
    await pool.query(
      `INSERT INTO scan_daily(symbol,ts,open,high,low,close,volume,financial,dismes)
       SELECT s,to_timestamp(t),o,h,l,c,v,f,d
         FROM unnest($1::text[],$2::float8[],$3::float8[],$4::float8[],$5::float8[],$6::float8[],$7::float8[],$8::float8[],$9::int[]) AS x(s,t,o,h,l,c,v,f,d)
       ON CONFLICT (symbol,ts) DO UPDATE SET open=EXCLUDED.open, high=EXCLUDED.high, low=EXCLUDED.low, close=EXCLUDED.close,
         volume=EXCLUDED.volume, financial=EXCLUDED.financial, dismes=EXCLUDED.dismes`,
      [col('symbol'), col('time'), col('open'), col('high'), col('low'), col('close'), col('volume'), col('financial'), col('dismes')]);
  }
}

async function load(file: string): Promise<number | null> {
  const rows: ScanRow[] = [];
  const found = await readB3Zip(file, (line) => { const r = parseScanLine(line); if (r) rows.push(r); });
  if (!found) return null; // ainda não publicado, ou dia sem pregão
  await save(rows);
  return rows.length;
}

export const setScanStatus = (status: string | null) => pool.query(
  'INSERT INTO scan_state(id,status) VALUES (1,$1) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status', [status]);

const lastDay = async (): Promise<number | null> => {
  const v = (await pool.query('SELECT extract(epoch from max(ts))::float8 AS t FROM scan_daily')).rows[0].t;
  return v == null ? null : Number(v);
};

/** Carga completa, ano a ano. A marca em scan_state só é posta no fim: interrompida, recomeça. */
async function backfill(years: number, now: number) {
  const year = new Date(now * 1000).getUTCFullYear();
  for (let y = year - years; y <= year; y++) {
    await setScanStatus(`carregando o histórico da B3: ano ${y} (${y - year + years + 1} de ${years + 1})`);
    if ((await load(`COTAHIST_A${y}.ZIP`)) == null) throw new Error(`a B3 não tem o arquivo de ${y}`);
  }
  await pool.query('UPDATE scan_state SET loaded=true WHERE id=1');
}

/** Pregões depois do último guardado, um arquivo pequeno por dia. */
async function catchUp(now: number) {
  const last = (await lastDay())!;
  for (let t = last + DAY; t <= now; t += DAY) {
    if (!isTradingDay(t + 12 * 3600) || t + 18 * 3600 > now) continue; // t é 00:00 de Brasília
    const d = new Date(t * 1000).toISOString().slice(0, 10).split('-');
    await load(`COTAHIST_D${d[2]}${d[1]}${d[0]}.ZIP`);
  }
}

async function compute(day: number) {
  const symbols = (await pool.query(
    `SELECT symbol FROM scan_daily WHERE ts > to_timestamp($1) - interval '45 days'
      GROUP BY symbol HAVING max(ts)=to_timestamp($1) AND sum(financial)/20 >= $2`, [day, MIN_FINANCIAL / 2])).rows.map((r) => r.symbol);
  const items: ScanItem[] = [];
  let scanned = 0;
  for (const symbol of symbols) {
    const rows: ScanRow[] = (await pool.query(
      `SELECT symbol, extract(epoch from ts)::float8 AS time, open, high, low, close, volume, financial, dismes
         FROM scan_daily WHERE symbol=$1 ORDER BY ts`, [symbol])).rows;
    if (rows.length >= MIN_CANDLES) scanned++;
    const item = scanSymbol(rows, day);
    if (item) items.push(item);
    await new Promise((r) => setImmediate(r)); // não prende o worker
  }
  await pool.query('UPDATE scan_state SET day=to_timestamp($1), computed_at=now(), status=NULL, scanned=$2, items=$3 WHERE id=1',
    [day, scanned, JSON.stringify(items)]);
  console.log(`varredura: ${items.length} papéis com sinal entre ${scanned}`);
}

/** Atualiza os dados e, se houver pregão novo, refaz a varredura. Lança erro se os dados ficarem para trás. */
export async function updateScan(years = historyYears(), now = Date.now() / 1000): Promise<void> {
  if (!years) return;
  await setScanStatus(null);
  const state = (await pool.query('SELECT loaded, extract(epoch from day)::float8 AS day FROM scan_state WHERE id=1')).rows[0];
  const stored = await lastDay();
  if (!state.loaded || stored == null || now - stored > GAP_DAYS * DAY) await backfill(years, now);
  await catchUp(now);
  await pool.query('DELETE FROM scan_daily WHERE ts < to_timestamp($1)', [now - (years * 365 + 40) * DAY]);
  const day = (await lastDay())!;
  if (state.day == null || Number(state.day) !== day) { await setScanStatus('calculando os sinais'); await compute(day); }
  // o arquivo sai à noite; um dia inteiro depois do pregão ele já tem de estar aqui
  if (day < lastSessionEnd(now - DAY) - DAY) throw new Error('a varredura está sem o arquivo dos últimos pregões');
}

export async function readScan(): Promise<ScanResult> {
  const r = (await pool.query(
    `SELECT extract(epoch from day)::float8 AS day, extract(epoch from computed_at)::float8 AS computed, status, scanned, items FROM scan_state WHERE id=1`)).rows[0];
  return { day: r?.day ?? null, computedAt: r?.computed ?? null, status: r?.status ?? null, scanned: r?.scanned ?? 0, items: r?.items ?? [] };
}
