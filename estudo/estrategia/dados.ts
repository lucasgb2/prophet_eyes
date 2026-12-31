/** Diário das ações da B3 (tabela scan_daily) a partir de um CSV: papel, epoch, abertura, máxima, mínima, fechamento, volume, financeiro, dismes e, se houver, a marca de evento (B ou C). */
import { readFileSync } from 'node:fs';
import { buildUniverse, isStock, type Paper, type UniverseRow } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';

/** As linhas de cada ação, na ordem do arquivo (tem de ser a das datas). */
export function readRows(csv: string): Map<string, UniverseRow[]> {
  const by = new Map<string, UniverseRow[]>();
  for (const line of readFileSync(csv, 'utf8').split('\n')) {
    const [symbol, time, open, high, low, close, volume, financial, dismes, event] = line.split(',');
    if (!isStock(symbol)) continue;
    (by.get(symbol) ?? by.set(symbol, []).get(symbol)!).push({ symbol, time: +time, open: +open, high: +high, low: +low, close: +close, volume: +volume, financial: +financial, dismes: +dismes, event: event === 'B' || event === 'C' ? event : null });
  }
  return by;
}
export const readUniverse = (csv: string): Paper[] => buildUniverse(readRows(csv));

/** BOVA11 no diário: CSV (epoch, abertura, máxima, mínima, fechamento, volume) ou a resposta do serviço de cotações. */
export const readBova = (file: string): Candle[] => {
  const text = readFileSync(file, 'utf8'), rows: number[][] = file.endsWith('.json') ? JSON.parse(text).candles : text.split('\n').filter(Boolean).map((l) => l.split(',').map(Number));
  return rows.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
};
