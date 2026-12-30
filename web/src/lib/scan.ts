/** Varredura: quais ações da B3 deram sinal no último pregão. Funções puras sobre o arquivo diário da B3. */
import { adjustSplits, parseLine, type HistRow } from './cotahist';
import { availableOn, INDICATORS, INDICATOR_IDS, type IndicatorId } from './indicators';
import { evaluate } from './suggest';

export type ScanRow = HistRow & { financial: number };

export const MIN_CANDLES = 60;
export const MIN_FINANCIAL = 1e6; // média diária mínima para entrar na varredura (R$)
const LIQUIDITY_DAYS = 20;
export const SCAN_IDS = INDICATOR_IDS.filter((id) => availableOn(id, '1d'));

/** Só o lote padrão (CODBDI 02), como os estudos de `estudo/` foram feitos. O app guarda todos os papéis: ver `parseDaily`. */
export function parseScanLine(l: string): ScanRow | null {
  if (l.slice(10, 12) !== '02') return null;
  const r = parseLine(l);
  if (r?.symbol === 'IBOV11') return null; // liquidação das opções do Ibovespa: é o índice, não um papel
  return r && { ...r, financial: Number(l.slice(170, 188)) / 100 };
}

export type ScanSignal = {
  id: IndicatorId; side: 1 | -1;
  /** Compra: vantagem sobre a régua em 5 candles, neste papel. null = poucas compras no histórico. */
  edgePct: number | null; buys: number | null; stable: boolean | null;
  /** Venda: fração das vezes em que caiu depois, e a mesma fração em um dia qualquer. */
  fallRate: number | null; baseFallRate: number | null;
};

export type ScanItem = { symbol: string; close: number; changePct: number | null; avgFinancial: number; candles: number; signals: ScanSignal[] };

export const avgFinancial = (rows: ScanRow[]) => {
  const last = rows.slice(-LIQUIDITY_DAYS);
  return last.reduce((a, r) => a + r.financial, 0) / LIQUIDITY_DAYS; // dia sem negócio conta como zero
};

/** `rows`: um papel, em ordem de data (o código é o do último pregão). null = não entra (pouco histórico, pouca liquidez, não negociou no dia ou sem sinal). */
export function scanSymbol(rows: ScanRow[], day: number): ScanItem | null {
  if (rows.length < MIN_CANDLES || rows.at(-1)!.time !== day) return null;
  const financial = avgFinancial(rows);
  if (financial < MIN_FINANCIAL) return null;
  const { candles } = adjustSplits(rows);
  const signals: ScanSignal[] = [];
  for (const id of SCAN_IDS) {
    const sig = INDICATORS[id].signals(candles);
    const side = Math.sign(sig.at(-1) ?? 0) as -1 | 0 | 1;
    if (!side) continue;
    const e = evaluate(candles, sig);
    signals.push({
      id, side,
      edgePct: side > 0 ? e?.edgePct ?? null : null, buys: side > 0 ? e?.signals ?? null : null, stable: side > 0 ? e?.stable ?? null : null,
      fallRate: side < 0 ? e?.sell?.fallRate ?? null : null, baseFallRate: side < 0 ? e?.sell?.baseFallRate ?? null : null,
    });
  }
  if (!signals.length) return null;
  const close = candles.at(-1)!.close, prev = candles.at(-2)?.close;
  return { symbol: rows.at(-1)!.symbol, close, changePct: prev ? (close / prev - 1) * 100 : null, avgFinancial: financial, candles: candles.length, signals };
}
