import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { validSymbol } from '@/lib/markets';
import { openingStudy } from '@/lib/opening';
import { profitStudyCandles } from '@/lib/data-check-store';
import type { Timeframe } from '@/lib/types';

export const dynamic = 'force-dynamic';
const PERIOD_S: Record<string, number> = { '5m': 300, '15m': 900, '30m': 1800, '60m': 3600 };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const dm = (day: string | null) => (day ? day.split('-').reverse().slice(0, 2).join('/') : '');

/**
 * Estudo da abertura de um papel da B3. `src=yfinance` (padrão): histórico intradiário do Yahoo (serviço `quotes`).
 * `src=profit`: os candles de minuto que a ponte do Profit gravou, sem os dias com conferência "ruim".
 */
export async function GET(req: Request) {
  try { await requireUser(); } catch (e) { if (e instanceof Response) return e; throw e; }
  const sp = new URL(req.url).searchParams;
  const symbol = (sp.get('symbol') ?? '').toUpperCase(), interval = sp.get('tf') ?? '';
  const n = Number(sp.get('n')), cost = Number(sp.get('cost'));
  const src = sp.get('src') === 'profit' ? 'profit' : 'yfinance';
  if (!validSymbol('b3', symbol) || symbol.startsWith('^') || !(interval in PERIOD_S)) return bad('papel ou tempo inválido');
  if (!Number.isInteger(n) || n < 1 || n > 40) return bad('informe de 1 a 40 candles');
  if (!(cost >= 0 && cost <= 2)) return bad('informe o custo entre 0 e 2%');

  if (src === 'profit') {
    const p = await profitStudyCandles(symbol, interval as Timeframe).catch(() => null);
    if (!p) return bad('não foi possível ler os candles gravados do Profit', 502);
    const result = openingStudy(p.candles, n, cost / 100, undefined, PERIOD_S[interval]);
    if (!result) {
      return bad(p.days
        ? `O Profit tem ${p.days} pregão(ões) gravado(s) de ${symbol}, desde ${dm(p.firstDay)}, mas nenhum completo para esta escolha (precisa do candle das 10h e de ${n} candles em sequência; o pregão de hoje não conta).${p.excludedBad ? ` ${p.excludedBad} dia(s) ficaram fora por conferência ruim.` : ''}`
        : `A ponte ainda não gravou candles de ${symbol}. Ela grava com o Profit aberto durante o pregão, só dos papéis da lista dela.`, 404);
    }
    return NextResponse.json({ ...result, source: 'profit', recorded: { days: p.days, firstDay: p.firstDay, excludedBad: p.excludedBad } });
  }

  const r = await fetch(`${process.env.QUOTES_URL ?? 'http://quotes:8000'}/intraday?symbol=${symbol}&interval=${interval}`, { signal: AbortSignal.timeout(60_000), cache: 'no-store' }).catch(() => null);
  const body = await r?.json().catch(() => null);
  if (!r?.ok) return bad(body?.error ?? 'não foi possível obter o histórico', 502);
  const candles = (body.candles as number[][]).map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }));
  const result = openingStudy(candles, n, cost / 100, undefined, PERIOD_S[interval]);
  return result ? NextResponse.json({ ...result, source: 'yfinance' }) : bad('não há pregões completos para essa escolha', 404);
}
