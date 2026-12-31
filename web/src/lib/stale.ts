/**
 * Os candles na tela estão atrasados? Se estiverem, o preço atual não pode ser desenhado sobre o último deles
 * (distorceria um candle de outro período) e a tela avisa até quando há dados. Funções puras.
 */
import { isTradingDay } from './market';
import { PERIOD_S } from './next-candle';
import type { Timeframe } from './types';

const BRT = 3 * 3600;
const OPEN_S = 10 * 3600;   // abertura do pregão (Brasília)
const UNTIL_S = 17 * 3600;  // até aqui há negócios o ano todo; depois não se cobra candle novo
const SLACK_S = 600;        // folga para o provedor publicar o candle

const brDay = (s: number) => new Date((s - BRT) * 1000).toISOString().slice(0, 10);
/** Segunda-feira da semana do dia (AAAA-MM-DD). */
const monday = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

/** Último pregão que já começou: 00:00 de Brasília dele, em epoch. */
function sessionStart(nowS: number): number {
  let day = Math.floor((nowS - BRT) / 86400) * 86400 + BRT;
  if (nowS < day + OPEN_S) day -= 86400;
  for (let i = 0; i < 15 && !isTradingDay(day + OPEN_S); i++) day -= 86400;
  return day;
}

export function candlesLate(lastTime: number, tf: Timeframe, nowS: number, alwaysOpen: boolean): boolean {
  const intraday = PERIOD_S[tf] < 86400;
  if (alwaysOpen) {
    const period = tf === '1mo' ? 31 * 86400 : PERIOD_S[tf];
    return nowS - lastTime > 2 * period + (intraday ? SLACK_S : 0);
  }
  const start = sessionStart(nowS);
  if (intraday) return Math.min(nowS, start + UNTIL_S) - lastTime > 2 * PERIOD_S[tf] + SLACK_S;
  const session = brDay(start), last = brDay(lastTime);
  if (tf === '1d') return last < session;
  if (tf === '1wk') return monday(last) < monday(session);
  return last.slice(0, 7) < session.slice(0, 7);
}

/** "sex., 27/11 16:45" (intradiário) ou "sex., 27/11"; com o ano, se não for o de agora. */
export function candleLabel(lastTime: number, tf: Timeframe, nowS = Date.now() / 1000): string {
  return new Date(lastTime * 1000).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit',
    ...(brDay(lastTime).slice(0, 4) === brDay(nowS).slice(0, 4) ? {} : { year: 'numeric' }),
    ...(PERIOD_S[tf] < 86400 ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}
