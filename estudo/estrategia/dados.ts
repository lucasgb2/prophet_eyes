/** Diário das ações da B3 (tabela scan_daily) a partir de um CSV: papel, epoch, abertura, máxima, mínima, fechamento, volume, financeiro, dismes. */
import { readFileSync } from 'node:fs';
import { buildUniverse, isStock, type Paper, type UniverseRow } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';

export function readUniverse(csv: string): Paper[] {
  const by = new Map<string, UniverseRow[]>();
  for (const line of readFileSync(csv, 'utf8').split('\n')) {
    const [symbol, time, open, high, low, close, volume, financial, dismes] = line.split(',');
    if (!isStock(symbol)) continue;
    (by.get(symbol) ?? by.set(symbol, []).get(symbol)!).push({ symbol, time: +time, open: +open, high: +high, low: +low, close: +close, volume: +volume, financial: +financial, dismes: +dismes });
  }
  return buildUniverse(by);
}

/** Resposta do serviço de cotações para o BOVA11 no diário. */
export const readBova = (json: string): Candle[] =>
  JSON.parse(readFileSync(json, 'utf8')).candles.map(([time, open, high, low, close, volume]: number[]) => ({ time, open, high, low, close, volume }));
