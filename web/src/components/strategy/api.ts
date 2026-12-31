import { useEffect, useState } from 'react';
import type { MarketId } from '@/lib/markets';
import type { StrategyRow, TestSummary } from '@/lib/strategy-store';
import { expectedTrades, MIN_TRADES, type PaperData } from '@/lib/strategy-test';
import type { Timeframe } from '@/lib/types';

/** Resposta de /api/strategies. `liquid`: as ações mais negociadas do último mês; `span`: o período do diário da B3 guardado. */
export type Data = { strategies: StrategyRow[]; variations: number; liquid: string[]; span: { from: number; to: number } | null; telegram: boolean; max: number };

/** Onde a estratégia é testada: todas as ações líquidas da B3 no diário, ou um papel e timeframe. */
export type Base = { mode: 'universe' | 'symbol'; market: MarketId; symbol: string; timeframe: Timeframe };
/** Timeframe que o plano da brapi não libera para o papel (robôs e avisos dependem dela). */
export type Blocked = (tf: string, p: { market: string; symbol: string }) => boolean;
/** Testes em andamento, um de cada vez. */
export type Queue = { ids: number[]; done: number; base: Base };

export const isOn = (t: TestSummary, b: Base) => t.mode === b.mode && (b.mode === 'universe' || (t.market === b.market && t.symbol === b.symbol && t.timeframe === b.timeframe));
/** Teste das regras de agora naquela base. */
export const testOn = (s: StrategyRow, b: Base) => s.tests.find((t) => t.current && isOn(t, b)) ?? null;
/** O teste que mais diz sobre a estratégia: das regras de agora e, de preferência, nas ações da B3, que têm mais operações. */
export const mainTest = (s: StrategyRow) => s.tests.find((t) => t.current && t.mode === 'universe') ?? s.tests.find((t) => t.current) ?? null;
// a inconclusiva fica depois da reprovada: poucas operações não dizem nada, e no topo ela pareceria a melhor
const RANK = { aprovada: 3, reprovada: 2, inconclusiva: 1 };
/** Para ordenar por "qual foi melhor": o veredito e, no mesmo veredito, a vantagem. Sem teste: null. */
export const testScore = (t: TestSummary | null) => (t ? RANK[t.verdict] * 1000 + (t.edgePct ?? -500) : null);
export const baseLabel = (b: { mode: string; symbol: string | null; timeframe: string }) => (b.mode === 'universe' ? 'Ações líquidas da B3 · 1d' : `${b.symbol} · ${b.timeframe}`);

export async function call(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; status: number; body: any; error: string }> {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const b = await r?.json().catch(() => null);
  return { ok: !!r?.ok, status: r?.status ?? 0, body: b, error: b?.error ?? (r ? `erro ${r.status}` : 'sem conexão com o Prophet') };
}

const BOVA_KEY = 'prophet_bova';
/** Comparar com o BOVA11? Desligado até a pessoa pedir; a escolha vale para a biblioteca e para o desempenho e fica neste navegador. */
export function useBova(): [on: boolean, set: (v: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => { try { setOn(localStorage.getItem(BOVA_KEY) === '1'); } catch {} }, []);
  return [on, (v) => { setOn(v); try { localStorage.setItem(BOVA_KEY, v ? '1' : '0'); } catch {} }];
}

export type Checked = PaperData & { error: string | null };
/** O histórico que há do papel escolhido para testar. null: ainda conferindo, ou a base são as ações da B3. */
export function usePaperData(b: Base): Checked | null {
  const [got, setGot] = useState<{ key: string; data: Checked } | null>(null);
  const key = b.mode === 'symbol' ? new URLSearchParams({ market: b.market, symbol: b.symbol, timeframe: b.timeframe }).toString() : '';
  useEffect(() => {
    if (!key) return;
    let stale = false;
    call(`/api/strategies/data?${key}`).then((r) => { if (!stale) setGot({ key, data: r.ok ? r.body : { candles: 0, from: null, to: null, noVolume: 0, level: 'none', error: r.error } }); });
    return () => { stale = true; };
  }, [key]);
  return key && got?.key === key ? got.data : null;
}

/**
 * Aviso de que a estratégia não deve juntar neste papel as operações que o teste exige. O ritmo vem do teste dela nas ações da
 * B3, então só vale para o diário delas; null: deve juntar, ou não dá para prever.
 */
export function fewNote(s: StrategyRow, b: Base, paper: PaperData | null): string | null {
  const rate = s.tests.find((t) => t.current && t.mode === 'universe')?.perPaperYear;
  if (rate == null || !paper || paper.level === 'none' || b.mode !== 'symbol' || b.market !== 'b3' || b.timeframe !== '1d') return null;
  const n = Math.round(expectedTrades(s.def, rate, paper.candles));
  return n >= MIN_TRADES.symbol ? null : `⚠️ Deve dar ${n < 2 ? 'quase nenhuma operação' : `umas ${n} operações`} aqui, e o teste exige ${MIN_TRADES.symbol}.`;
}
