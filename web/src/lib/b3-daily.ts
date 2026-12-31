/**
 * Diário oficial da B3: os arquivos COTAHIST que o worker baixa toda noite (tabela scan_daily). Só tem pregões encerrados, cobre qualquer
 * papel (ações, units, ETFs, FIIs, Fiagros e BDRs) desde o começo da base e não gasta a cota da brapi. Um papel que mudou de código
 * (EMBR3 virou EMBJ3) tem uma série só, achada por qualquer um deles.
 */
import { chainOf, type Link } from './b3-codes';
import { adjustSplits } from './cotahist';
import { historyFrom } from './cotahist-import';
import { pool } from './db';
import type { HistoryStatus } from './history-status';
import { lastSessionEnd } from './market';
import type { ScanRow } from './scan';
import { brDayNo } from './strategy';
import type { Candle } from './types';

/** O arquivo costuma sair entre 20h30 e 21h30. Passado este tempo do fim do pregão, conta como atrasado. */
const LATE_S = 4 * 3600;
const GONE_DAYS = 15;

export type FileDaily = {
  candles: Candle[];
  /** Os códigos que o papel já teve, do mais antigo ao atual. */
  codes: string[];
  /** Último pregão que o arquivo cobre: o papel pode não ter negociado nele. */
  day: number;
  /** Já inclui o último pregão encerrado. */
  complete: boolean;
  /** Falta o último pregão, e já passou da hora de ele chegar. */
  late: boolean;
  /** Sem negócios há semanas: saiu da bolsa, ou quase não negocia. */
  ended: boolean;
};

const chain = async (symbol: string) => chainOf(symbol, (await pool.query<Link>(`SELECT symbol, previous, extract(epoch from since)::float8 AS since FROM b3_codes ORDER BY since, symbol`)).rows);

/** As linhas do arquivo para um papel, com preços nominais, em ordem de data e com as dos códigos que ele já teve. */
export async function dailyRows(symbol: string): Promise<{ rows: ScanRow[]; codes: string[] }> {
  const codes = await chain(symbol);
  const { rows } = await pool.query<ScanRow>(
    `SELECT symbol, extract(epoch from ts)::float8 AS time, open, high, low, close, volume, financial, dismes, event FROM scan_daily WHERE symbol = ANY($1) ORDER BY ts`, [codes.map((c) => c.symbol)]);
  return { rows: rows.filter((r) => codes.some((c) => c.symbol === r.symbol && r.time >= c.from && r.time < c.until)), codes: codes.map((c) => c.symbol) };
}

/** Diário de um papel, ajustado por desdobramentos. null: ele não está no arquivo (índice, estreia de hoje) ou ainda não há arquivo. */
export async function fileDaily(symbol: string, nowS = Date.now() / 1000): Promise<FileDaily | null> {
  const { rows, codes } = await dailyRows(symbol);
  if (!rows.length) return null;
  const read = (await pool.query('SELECT extract(epoch from day)::float8 AS day FROM scan_state WHERE id=1')).rows[0]?.day ?? 0, last = rows[rows.length - 1].time;
  const day = Math.max(read, last), end = lastSessionEnd(nowS), complete = brDayNo(day) >= brDayNo(end);
  return { candles: adjustSplits(rows).candles, codes, day, complete, late: !complete && nowS > end + LATE_S, ended: brDayNo(day) - brDayNo(last) > GONE_DAYS };
}

/** O que a base tem de um papel, para a tela dizer. */
export async function historyOf(symbol: string): Promise<HistoryStatus> {
  const from = historyFrom();
  if (!from || symbol.startsWith('^')) return { state: 'off' };
  const codes = await chain(symbol), k = codes.map((c) => c.symbol).lastIndexOf(symbol), a = codes[0], z = codes[codes.length - 1], from0 = (c: { from: number }) => Math.max(c.from, 0);
  const { rows: [r] } = await pool.query(
    `SELECT (SELECT extract(epoch from min(ts))::float8 FROM scan_daily WHERE symbol=$1 AND ts >= to_timestamp($2)) AS first,
            (SELECT extract(epoch from max(ts))::float8 FROM scan_daily WHERE symbol=$3 AND ts >= to_timestamp($4)) AS last,
            (SELECT extract(epoch from day)::float8 FROM scan_state WHERE id=1) AS day, (SELECT since FROM scan_state WHERE id=1) AS since, (SELECT status FROM scan_state WHERE id=1) AS status`,
    [a.symbol, from0(a), z.symbol, from0(z)]);
  const known = { since: r.first ?? undefined, last: r.last != null && r.day != null && brDayNo(r.day) - brDayNo(r.last) > GONE_DAYS ? r.last : undefined,
    before: [...new Set(codes.slice(0, k).map((c) => c.symbol))].filter((c) => c !== symbol), now: k < codes.length - 1 ? codes[codes.length - 1].symbol : undefined, changed: k < codes.length - 1 ? codes[codes.length - 2].until : undefined };
  if (r.since == null || r.since > from) return { state: 'loading', detail: r.status ?? undefined, ...known };
  return { state: r.first == null ? 'empty' : 'done', ...known };
}
