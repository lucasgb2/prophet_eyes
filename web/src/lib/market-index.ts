/** Diário do BOVA11, para comparar no teste e para as estratégias que olham o mercado. */
import { fileDaily } from './b3-daily';
import { getCandles, ruleCandles } from './candles';
import { brDayNo, usesMarket, type Strategy } from './strategy';
import type { Candle } from './types';
import { yfCandles } from './yf';

const BOVA = 'BOVA11', TTL_S = 600;
let kept: { at: number; candles: Candle[] } | null = null;

/** Do arquivo oficial da B3, como as ações. Só sem ele (HISTORY_FROM=0) vêm os 5 anos do yfinance. Guardado em memória por 10 minutos. */
export async function bovaDaily(nowS = Date.now() / 1000): Promise<Candle[]> {
  if (kept && nowS - kept.at < TTL_S) return kept.candles;
  const candles = (await fileDaily(BOVA, nowS)) ? (await ruleCandles(BOVA, '1d', 'b3', 'production', nowS)).candles
    : await yfCandles(BOVA, '1d').catch(async () => (await getCandles(BOVA, '1d', 'b3')).candles);
  kept = { at: nowS, candles };
  return candles;
}

/**
 * O que uma estratégia precisa do mercado para avaliar o candle `last` (o último fechado): null se ela não olha o mercado,
 * a série se já tem aquele dia, ou 'wait' se o dia ainda não chegou. Sem essa espera, o candle seria avaliado sem o
 * BOVA11 e o sinal dele se perderia.
 */
export async function marketFor(s: Strategy, last: Candle | undefined, nowS = Date.now() / 1000): Promise<Candle[] | null | 'wait'> {
  if (!usesMarket(s)) return null;
  const candles = await bovaDaily(nowS), day = last ? brDayNo(last.time) : null;
  // só espera pelo dia mais novo: um pregão antigo que falte no BOVA11 não pode parar tudo
  return day !== null && candles.length > 0 && brDayNo(candles[candles.length - 1].time) < day ? 'wait' : candles;
}
