/**
 * Estratégia: passos em ordem, cada passo com condições que valem no mesmo candle, janela máxima, e saída por stop, alvo,
 * prazo e/ou condição de venda. Funções puras. As definições exatas estão em estudo/estrategia/criterios.md; mudar o
 * significado de uma condição exige registrar a mudança lá. Só compra, e nunca envia ordens: este arquivo só lê candles.
 */
import type { ExitPlan } from './backtest';
import { above, atLeast, atr, availableOn, ema, INDICATORS, INDICATOR_IDS, rsi, sma, type IndicatorId, type Series } from './indicators';
import type { Candle } from './types';

export type MaKind = 'ema' | 'sma';
/** 'min': pelo menos x; 'max': no máximo x. */
export type Op = 'min' | 'max';
export type Cond =
  | { t: 'above_ma' | 'below_ma' | 'ma_turn_up' | 'ma_turn_down'; ma: MaKind; n: number }
  | { t: 'ma_rising'; ma: MaKind; n: number; k: number }
  | { t: 'ma_cross_up' | 'ma_cross_down'; ma: MaKind; n: number; slow: number }
  | { t: 'touch_ma'; ma: MaKind; n: number; tolPct: number }
  | { t: 'rsi_turn_up' | 'rsi_range'; n: number; from: number; to: number }
  | { t: 'rsi_cross_up'; n: number; level: number }
  | { t: 'volume_above'; n: number; mult: number }
  | { t: 'volume_dry'; n: number; base: number; mult: number }
  | { t: 'bullish' | 'break_ref_high' }
  | { t: 'change' | 'market_change'; op: Op; pct: number }
  | { t: 'close_pos'; min: number }
  | { t: 'lower_closes' | 'break_high' | 'break_low' | 'false_break'; n: number }
  | { t: 'atr_ratio'; n: number; slow: number; max: number }
  | { t: 'indicator'; id: IndicatorId };
export type CondType = Cond['t'];
export type Step = { conds: Cond[] };
/** Stop que depende dos candles: mínima da montagem (do passo 1 ao sinal), dos últimos n candles, ou k × ATR(n) da entrada. */
export type StopRule = { t: 'setup' } | { t: 'low'; n: number } | { t: 'atr'; n: number; k: number };
/** Alvo de k × o risco (entrada − stop), ou na máxima dos n candles anteriores (anda a cada candle). */
export type TargetRule = { t: 'r'; k: number } | { t: 'high'; n: number };
export type Exit = {
  stopPct: number | null; targetPct: number | null; maxBars: number | null;
  // só aparecem quando usados: assim uma estratégia antiga continua com o mesmo JSON (e a mesma identidade)
  stop?: StopRule; target?: TargetRule;
  /** Só com stop: em vez de vender quando o preço toca nele, vende no fechamento do candle que tocou. */
  stopAt?: 'close';
  /** Vende na abertura seguinte se qualquer uma valer no fechamento. */
  when?: Cond[];
};
export type Strategy = { steps: Step[]; window: number; exit: Exit };

export const COND_TYPES: CondType[] = [
  'above_ma', 'below_ma', 'touch_ma', 'ma_rising', 'ma_turn_up', 'ma_turn_down', 'ma_cross_up', 'ma_cross_down',
  'rsi_turn_up', 'rsi_range', 'rsi_cross_up', 'volume_above', 'volume_dry',
  'bullish', 'change', 'close_pos', 'lower_closes', 'break_high', 'break_low', 'false_break', 'break_ref_high',
  'atr_ratio', 'market_change', 'indicator'];
/** As que fazem sentido como venda. */
export const EXIT_COND_TYPES: CondType[] = ['ma_cross_down', 'ma_turn_down', 'below_ma', 'break_low', 'rsi_range', 'indicator'];
export const LIMITS = { steps: 5, condsPerStep: 6, conds: 15, window: 100, when: 3 };

/** Condição nova, com valores iniciais comuns. */
export function newCond(t: CondType): Cond {
  switch (t) {
    case 'above_ma': case 'below_ma': return { t, ma: 'ema', n: 21 };
    case 'ma_turn_up': case 'ma_turn_down': return { t, ma: 'ema', n: 9 };
    case 'ma_rising': return { t, ma: 'ema', n: 21, k: 5 };
    case 'ma_cross_up': case 'ma_cross_down': return { t, ma: 'ema', n: 9, slow: 21 };
    case 'touch_ma': return { t, ma: 'ema', n: 21, tolPct: 0.5 };
    case 'rsi_turn_up': return { t, n: 14, from: 40, to: 50 };
    case 'rsi_range': return { t, n: 14, from: 40, to: 60 };
    case 'rsi_cross_up': return { t, n: 14, level: 30 };
    case 'volume_above': return { t, n: 20, mult: 1 };
    case 'volume_dry': return { t, n: 3, base: 20, mult: 0.8 };
    case 'change': return { t, op: 'min', pct: 1 };
    case 'market_change': return { t, op: 'max', pct: -1 };
    case 'close_pos': return { t, min: 70 };
    case 'lower_closes': return { t, n: 3 };
    case 'break_high': case 'false_break': return { t, n: 20 };
    case 'break_low': return { t, n: 10 };
    case 'atr_ratio': return { t, n: 7, slow: 50, max: 0.75 };
    case 'indicator': return { t, id: 'macd' };
    case 'bullish': case 'break_ref_high': return { t };
  }
}

// ---------------------------------------------------------------------------------------------------- validação

const isInt = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const isNum = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const isMa = (x: unknown): x is MaKind => x === 'ema' || x === 'sma';

function cleanCond(x: any): Cond | string {
  if (!x || typeof x !== 'object') return 'condição inválida';
  const ma = isMa(x.ma) && isInt(x.n, 2, 400), BAD_MA = 'média inválida (use de 2 a 400 candles)';
  switch (x.t) {
    case 'above_ma': case 'below_ma': case 'ma_turn_up': case 'ma_turn_down':
      return ma ? { t: x.t, ma: x.ma, n: x.n } : BAD_MA;
    case 'ma_rising':
      return ma && isInt(x.k, 1, 100) ? { t: 'ma_rising', ma: x.ma, n: x.n, k: x.k } : 'média subindo inválida (média de 2 a 400 candles, comparada com 1 a 100 candles antes)';
    case 'ma_cross_up': case 'ma_cross_down':
      return ma && isInt(x.slow, 3, 400) && x.n < x.slow ? { t: x.t, ma: x.ma, n: x.n, slow: x.slow } : 'cruzamento inválido (a média rápida precisa ter menos candles que a lenta, até 400)';
    case 'touch_ma':
      return ma && isNum(x.tolPct, 0, 10) ? { t: 'touch_ma', ma: x.ma, n: x.n, tolPct: x.tolPct } : 'tolerância ou média inválida (tolerância de 0 a 10%)';
    case 'rsi_turn_up': case 'rsi_range':
      return isInt(x.n, 2, 100) && isNum(x.from, 0, 100) && isNum(x.to, 0, 100) && x.from <= x.to ? { t: x.t, n: x.n, from: x.from, to: x.to } : 'faixa do IFR inválida (de 0 a 100, o primeiro número não pode passar do segundo)';
    case 'rsi_cross_up':
      return isInt(x.n, 2, 100) && isNum(x.level, 0, 100) ? { t: 'rsi_cross_up', n: x.n, level: x.level } : 'nível do IFR inválido (0 a 100)';
    case 'volume_above':
      return isInt(x.n, 1, 400) && isNum(x.mult, 0.1, 20) ? { t: 'volume_above', n: x.n, mult: x.mult } : 'volume inválido (média de 1 a 400 candles, vezes de 0,1 a 20)';
    case 'volume_dry':
      return isInt(x.n, 1, 50) && isInt(x.base, 2, 400) && isNum(x.mult, 0.1, 5) ? { t: 'volume_dry', n: x.n, base: x.base, mult: x.mult } : 'volume seco inválido (últimos 1 a 50 candles, contra 2 a 400 anteriores, vezes de 0,1 a 5)';
    case 'change': case 'market_change':
      return (x.op === 'min' || x.op === 'max') && isNum(x.pct, -50, 50) ? { t: x.t, op: x.op, pct: x.pct } : 'variação inválida (de -50% a 50%)';
    case 'close_pos': return isNum(x.min, 1, 100) ? { t: 'close_pos', min: x.min } : 'posição do fechamento inválida (de 1 a 100%)';
    case 'lower_closes': return isInt(x.n, 1, 20) ? { t: 'lower_closes', n: x.n } : 'quedas seguidas inválidas (de 1 a 20)';
    case 'bullish': case 'break_ref_high': return { t: x.t };
    case 'break_high': case 'break_low': case 'false_break': return isInt(x.n, 1, 400) ? { t: x.t, n: x.n } : 'rompimento inválido (1 a 400 candles)';
    case 'atr_ratio':
      return isInt(x.n, 2, 100) && isInt(x.slow, 3, 400) && x.n < x.slow && isNum(x.max, 0.1, 2) ? { t: 'atr_ratio', n: x.n, slow: x.slow, max: x.max } : 'volatilidade inválida (o ATR rápido precisa ter menos candles que o lento, vezes de 0,1 a 2)';
    case 'indicator': return INDICATOR_IDS.includes(x.id) ? { t: 'indicator', id: x.id } : 'indicador desconhecido';
    default: return 'tipo de condição desconhecido';
  }
}

/** Saída conferida e normalizada, ou o que está errado nela. */
function cleanExit(e: any): Exit | string {
  const stopPct = e.stopPct ?? null, targetPct = e.targetPct ?? null, maxBars = e.maxBars ?? null;
  if (stopPct !== null && !isNum(stopPct, 0.1, 50)) return 'stop loss de 0,1% a 50%';
  if (targetPct !== null && !isNum(targetPct, 0.1, 500)) return 'stop gain de 0,1% a 500%';
  if (maxBars !== null && !isInt(maxBars, 1, 500)) return 'prazo de 1 a 500 candles';
  const out: Exit = { stopPct, targetPct, maxBars };
  if (e.stop != null) {
    if (stopPct !== null) return 'escolha um só tipo de stop loss';
    const x = e.stop;
    if (x.t === 'setup') out.stop = { t: 'setup' };
    else if (x.t === 'low' && isInt(x.n, 1, 400)) out.stop = { t: 'low', n: x.n };
    else if (x.t === 'atr' && isInt(x.n, 2, 100) && isNum(x.k, 0.1, 20)) out.stop = { t: 'atr', n: x.n, k: x.k };
    else return 'stop loss inválido (mínima de 1 a 400 candles, ou de 0,1 a 20 vezes um ATR de 2 a 100 candles)';
  }
  if (e.stopAt != null) {
    if (e.stopAt !== 'close') return 'momento do stop loss inválido';
    if (stopPct === null && !out.stop) return 'vender no fechamento quando o stop loss é tocado precisa de um stop loss';
    out.stopAt = 'close';
  }
  if (e.target != null) {
    if (targetPct !== null) return 'escolha um só tipo de stop gain';
    const x = e.target;
    if (x.t === 'r' && isNum(x.k, 0.1, 50)) out.target = { t: 'r', k: x.k };
    else if (x.t === 'high' && isInt(x.n, 1, 400)) out.target = { t: 'high', n: x.n };
    else return 'stop gain inválido (de 0,1 a 50 vezes o risco, ou a máxima de 1 a 400 candles)';
    if (out.target.t === 'r' && stopPct === null && !out.stop) return 'stop gain em vezes o risco precisa de um stop loss';
  }
  if (e.when != null) {
    if (!Array.isArray(e.when) || e.when.length > LIMITS.when) return `no máximo ${LIMITS.when} condições de venda`;
    const when: Cond[] = [];
    for (const r of e.when) {
      const c = cleanCond(r);
      if (typeof c === 'string') return `venda: ${c}`;
      if (!EXIT_COND_TYPES.includes(c.t)) return 'essa condição não serve para vender';
      when.push(c);
    }
    if (when.length) out.when = when;
  }
  if (stopPct === null && targetPct === null && maxBars === null && !out.stop && !out.target && !out.when) return 'defina pelo menos uma saída: stop loss, stop gain, prazo ou condição de venda';
  return out;
}

/** Confere e normaliza uma estratégia vinda de fora (a forma normalizada serve de identidade: mesmo JSON = mesma estratégia). */
export function validateStrategy(x: unknown): { ok: true; value: Strategy } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const s = x as any;
  if (!s || typeof s !== 'object' || !Array.isArray(s.steps)) return bad('estratégia inválida');
  if (!s.steps.length || s.steps.length > LIMITS.steps) return bad(`use de 1 a ${LIMITS.steps} passos`);
  const steps: Step[] = [];
  let total = 0;
  for (let k = 0; k < s.steps.length; k++) {
    const raw = s.steps[k]?.conds;
    if (!Array.isArray(raw) || !raw.length) return bad(`o passo ${k + 1} precisa de pelo menos uma condição`);
    if (raw.length > LIMITS.condsPerStep) return bad(`o passo ${k + 1} passa de ${LIMITS.condsPerStep} condições`);
    const conds: Cond[] = [];
    for (const r of raw) {
      const c = cleanCond(r);
      if (typeof c === 'string') return bad(`passo ${k + 1}: ${c}`);
      if (c.t === 'break_ref_high' && k === 0) return bad('o passo 1 não pode usar “máxima do candle do passo anterior”: não há passo anterior');
      conds.push(c);
    }
    total += conds.length;
    steps.push({ conds });
  }
  if (total > LIMITS.conds) return bad(`no máximo ${LIMITS.conds} condições no total`);
  if (!isInt(s.window, 1, LIMITS.window)) return bad(`a janela vai de 1 a ${LIMITS.window} candles`);
  const exit = cleanExit(s.exit ?? {});
  if (typeof exit === 'string') return bad(exit);
  return { ok: true, value: { steps, window: s.window, exit } };
}

/** As mesmas regras? Não depende da ordem das chaves, que o JSONB muda. */
export function sameRules(a: unknown, b: unknown): boolean {
  const x = validateStrategy(a), y = validateStrategy(b);
  return x.ok && y.ok && JSON.stringify(x.value) === JSON.stringify(y.value);
}

/** Todas as condições: as dos passos e as de venda. */
const allConds = (s: Strategy) => [...s.steps.flatMap((x) => x.conds), ...(s.exit.when ?? [])];
export const usesMarket = (s: Strategy) => allConds(s).some((c) => c.t === 'market_change');
/** Olha o volume: sem ele (falha da fonte no intradiário), a regra não é confiável. */
export const usesVolume = (s: Strategy) => allConds(s).some((c) => c.t === 'volume_above' || c.t === 'volume_dry' || (c.t === 'indicator' && (c.id === 'obv' || c.id === 'vwap')));

/** Por que a estratégia não funciona neste mercado e timeframe, ou null se funciona. */
export function unfit(s: Strategy, market: string, timeframe: string): string | null {
  if (usesMarket(s) && (market !== 'b3' || timeframe !== '1d')) return 'Esta estratégia olha a variação do BOVA11 no dia: só funciona no diário da B3.';
  const id = allConds(s).find((c) => c.t === 'indicator' && !availableOn(c.id, timeframe));
  return id ? 'O VWAP só funciona em timeframes de minutos.' : null;
}

// ---------------------------------------------------------------------------------------------------- avaliação

const WARMUP: Partial<Record<IndicatorId, number>> = { sma200: 200, sma50: 50, adx: 30, macd: 35, bb: 20, donchian: 20, sma20: 20, ema21: 21, stoch: 20, obv: 20 };

/** Candles que a condição precisa, contando o do sinal. */
function needs(c: Cond): number {
  switch (c.t) {
    case 'above_ma': case 'below_ma': case 'touch_ma': return c.n;
    case 'ma_rising': return c.n + c.k;
    case 'ma_turn_up': case 'ma_turn_down': case 'rsi_cross_up': return c.n + 2;
    case 'ma_cross_up': case 'ma_cross_down': return c.slow + 1;
    case 'rsi_turn_up': return c.n + 3;
    case 'volume_dry': return c.n + c.base;
    case 'atr_ratio': return c.slow;
    case 'indicator': return WARMUP[c.id] ?? 15;
    default: return 'n' in c ? c.n + 1 : 2;
  }
}

/** Quantos candles os indicadores precisam antes de poderem dar sinal (a régua só vale a partir daí). */
export const warmup = (s: Strategy): number => Math.max(2, s.exit.stop?.t === 'atr' ? s.exit.stop.n : 0, ...allConds(s).map(needs));

/** Dia de pregão (horário de Brasília) de um instante. */
export const brDayNo = (t: number) => Math.floor((t - 3 * 3600) / 86400);

/** Variação de cada dia do BOVA11, em %. Guardada por lista: um teste usa a mesma em centenas de papéis. */
const changes = new WeakMap<Candle[], Map<number, number>>();
function marketChanges(m: Candle[]): Map<number, number> {
  const hit = changes.get(m);
  if (hit) return hit;
  const made = new Map(m.slice(1).map((x, i) => [brDayNo(x.time), (x.close / m[i].close - 1) * 100]));
  changes.set(m, made);
  return made;
}

/** Maior máxima ou menor mínima dos n candles anteriores a cada um (sem contar o próprio). */
export const previous = (c: Candle[], n: number, side: 'high' | 'low'): Series => c.map((_, i) => {
  if (i < n) return null;
  let v = c[i - 1][side];
  for (let k = i - n; k < i - 1; k++) v = side === 'high' ? Math.max(v, c[k].high) : Math.min(v, c[k].low);
  return v;
});

/** Séries compartilhadas entre condições (a mesma média não é calculada duas vezes). */
function memo(c: Candle[], market: Candle[] | null) {
  const cache = new Map<string, unknown>();
  const closes = c.map((x) => x.close), volumes = c.map((x) => x.volume);
  const get = <T,>(key: string, make: () => T): T => (cache.has(key) ? (cache.get(key) as T) : (cache.set(key, make()), cache.get(key) as T));
  return {
    ma: (k: MaKind, n: number) => get<Series>(`${k}${n}`, () => (k === 'ema' ? ema(closes, n) : sma(closes, n))),
    rsi: (n: number) => get<Series>(`rsi${n}`, () => rsi(closes, n)),
    atr: (n: number) => get<Series>(`atr${n}`, () => atr(c, n)),
    volAvg: (n: number) => get<Series>(`vol${n}`, () => sma(volumes, n)),
    prevHigh: (n: number) => get<Series>(`hi${n}`, () => previous(c, n, 'high')),
    prevLow: (n: number) => get<Series>(`lo${n}`, () => previous(c, n, 'low')),
    signals: (id: IndicatorId) => get<number[]>(`sig${id}`, () => INDICATORS[id].signals(c)),
    marketChange: () => get<Series>('mercado', () => { const m = market ? marketChanges(market) : null; return c.map((x) => m?.get(brDayNo(x.time)) ?? null); }),
  };
}
type Memo = ReturnType<typeof memo>;

const within = (op: Op, v: number, pct: number) => (op === 'min' ? atLeast(v, pct) : atLeast(pct, v));

/**
 * Candles em que uma condição vale (as que dependem do passo anterior ficam para o encadeamento). `selling`: na saída,
 * o "sinal de um indicador" é o de venda.
 */
function condSeries(c: Candle[], cond: Cond, m: Memo, selling = false): boolean[] {
  switch (cond.t) {
    case 'above_ma': { const a = m.ma(cond.ma, cond.n); return c.map((x, i) => a[i] !== null && above(x.close, a[i]!)); }
    case 'below_ma': { const a = m.ma(cond.ma, cond.n); return c.map((x, i) => a[i] !== null && above(a[i]!, x.close)); }
    case 'touch_ma': {
      const a = m.ma(cond.ma, cond.n), t = cond.tolPct / 100;
      return c.map((x, i) => a[i] !== null && atLeast(a[i]! * (1 + t), x.low) && atLeast(x.high, a[i]! * (1 - t)));
    }
    case 'ma_rising': { const a = m.ma(cond.ma, cond.n), k = cond.k; return c.map((_, i) => i >= k && a[i - k] !== null && above(a[i]!, a[i - k]!)); }
    case 'ma_turn_up': { const a = m.ma(cond.ma, cond.n); return c.map((_, i) => i >= 2 && a[i - 2] !== null && above(a[i]!, a[i - 1]!) && atLeast(a[i - 2]!, a[i - 1]!)); }
    case 'ma_turn_down': { const a = m.ma(cond.ma, cond.n); return c.map((_, i) => i >= 2 && a[i - 2] !== null && above(a[i - 1]!, a[i]!) && atLeast(a[i - 1]!, a[i - 2]!)); }
    case 'ma_cross_up': case 'ma_cross_down': {
      const f = m.ma(cond.ma, cond.n), s = m.ma(cond.ma, cond.slow), up = cond.t === 'ma_cross_up';
      return c.map((_, i) => i >= 1 && s[i - 1] !== null && (up ? atLeast(s[i - 1]!, f[i - 1]!) && above(f[i]!, s[i]!) : atLeast(f[i - 1]!, s[i - 1]!) && above(s[i]!, f[i]!)));
    }
    case 'rsi_turn_up': {
      const r = m.rsi(cond.n);
      return c.map((_, i) => i >= 2 && r[i] !== null && r[i - 1] !== null && r[i - 2] !== null
        && above(r[i]!, r[i - 1]!) && atLeast(r[i - 2]!, r[i - 1]!) && atLeast(r[i - 1]!, cond.from) && atLeast(cond.to, r[i - 1]!));
    }
    case 'rsi_range': { const r = m.rsi(cond.n); return c.map((_, i) => r[i] !== null && atLeast(r[i]!, cond.from) && atLeast(cond.to, r[i]!)); }
    case 'rsi_cross_up': { const r = m.rsi(cond.n); return c.map((_, i) => i >= 1 && r[i] !== null && r[i - 1] !== null && above(cond.level, r[i - 1]!) && atLeast(r[i]!, cond.level)); }
    case 'volume_above': { const a = m.volAvg(cond.n); return c.map((x, i) => i >= 1 && a[i - 1] !== null && a[i - 1]! > 0 && above(x.volume, cond.mult * a[i - 1]!)); }
    case 'volume_dry': { const a = m.volAvg(cond.n), b = m.volAvg(cond.base); return c.map((_, i) => i >= cond.n && b[i - cond.n] !== null && b[i - cond.n]! > 0 && above(cond.mult * b[i - cond.n]!, a[i]!)); }
    case 'bullish': return c.map((x) => x.close > x.open);
    case 'change': return c.map((x, i) => i >= 1 && within(cond.op, (x.close / c[i - 1].close - 1) * 100, cond.pct));
    case 'market_change': { const a = m.marketChange(); return c.map((_, i) => a[i] !== null && within(cond.op, a[i]!, cond.pct)); }
    case 'close_pos': return c.map((x) => x.high > x.low && atLeast(((x.close - x.low) / (x.high - x.low)) * 100, cond.min));
    case 'lower_closes': return c.map((_, i) => { if (i < cond.n) return false; for (let k = 0; k < cond.n; k++) if (!above(c[i - k - 1].close, c[i - k].close)) return false; return true; });
    case 'break_high': { const a = m.prevHigh(cond.n); return c.map((x, i) => a[i] !== null && above(x.close, a[i]!)); }
    case 'break_low': { const a = m.prevLow(cond.n); return c.map((x, i) => a[i] !== null && above(a[i]!, x.close)); }
    case 'false_break': { const a = m.prevLow(cond.n); return c.map((x, i) => a[i] !== null && above(a[i]!, x.low) && above(x.close, a[i]!)); }
    case 'atr_ratio': { const f = m.atr(cond.n), s = m.atr(cond.slow); return c.map((_, i) => s[i] !== null && atLeast(cond.max * s[i]!, f[i]!)); }
    case 'indicator': { const s = m.signals(cond.id); return c.map((_, i) => (selling ? s[i] < 0 : s[i] > 0)); }
    case 'break_ref_high': return new Array<boolean>(c.length).fill(true); // conferido no encadeamento
  }
}

export type Signals = {
  /** Candles em que o sinal de compra sai (no fechamento deles). */
  signal: boolean[];
  /** Para cada sinal, o candle em que cada passo se cumpriu (o último é o do próprio sinal). */
  steps: (number[] | null)[];
};

/**
 * Sinais de compra da estratégia. Só usa candles até o avaliado. Encadeamento: o candle de cada passo é o mais recente
 * em que o passo anterior se cumpriu (antes do candle atual, se o passo rompe a máxima desse candle). Sinais em
 * candles seguidos contam só o primeiro, e uma estratégia só dá novo sinal depois de o primeiro passo acontecer de novo.
 * `market`: diário do BOVA11, só para as condições que olham o mercado (sem ele, elas não valem).
 */
export const strategySignals = (c: Candle[], s: Strategy, market: Candle[] | null = null): Signals => signalsOf(c, s, memo(c, market));

function signalsOf(c: Candle[], s: Strategy, m: Memo): Signals {
  const n = c.length;
  const signal = new Array<boolean>(n).fill(false), steps = new Array<number[] | null>(n).fill(null);
  if (!n) return { signal, steps };
  let end: boolean[] = [], start: number[] = [];
  const refs: number[][] = []; // refs[k][i]: candle do passo anterior usado pelo passo k no candle i
  s.steps.forEach((step, k) => {
    const needsRef = step.conds.some((x) => x.t === 'break_ref_high');
    const stat = step.conds.map((x) => condSeries(c, x, m));
    const ok = (i: number) => stat.every((a) => a[i]);
    const nextEnd = new Array<boolean>(n).fill(false), nextStart = new Array<number>(n).fill(-1), from = new Array<number>(n).fill(-1);
    if (k === 0) {
      for (let i = 0; i < n; i++) if (ok(i)) { nextEnd[i] = true; nextStart[i] = i; }
    } else {
      // latest[j] = último candle até j em que o passo anterior se cumpriu
      const latest = new Array<number>(n).fill(-1);
      for (let j = 0, last = -1; j < n; j++) { if (end[j]) last = j; latest[j] = last; }
      for (let i = 0; i < n; i++) {
        const ref = needsRef ? (i > 0 ? latest[i - 1] : -1) : latest[i];
        if (ref < 0 || !ok(i)) continue;
        if (needsRef && !above(c[i].close, c[ref].high)) continue;
        nextEnd[i] = true; nextStart[i] = start[ref]; from[i] = ref;
      }
    }
    end = nextEnd; start = nextStart; refs.push(from);
  });
  // "fresca" = cadeia completa, dentro da janela e com o primeiro passo depois do último sinal. Só o primeiro candle
  // de uma sequência de candles frescos dá sinal: um estado que dura vários candles avisa uma vez.
  let lastSignal = -1, prevFresh = false;
  for (let i = 0; i < n; i++) {
    const fresh = end[i] && i - start[i] <= s.window && start[i] > lastSignal;
    if (fresh && !prevFresh) {
      signal[i] = true; lastSignal = i;
      const path = new Array<number>(refs.length);
      for (let k = refs.length - 1, j = i; k >= 0; k--) { path[k] = j; j = refs[k][j]; }
      steps[i] = path;
    }
    prevFresh = fresh;
  }
  return { signal, steps };
}

/** O que o teste no histórico e o robô precisam para operar a estratégia: os dois usam este mesmo plano. */
export type StrategyPlan = ExitPlan & Signals;

export function strategyPlan(c: Candle[], s: Strategy, market: Candle[] | null = null): StrategyPlan {
  const m = memo(c, market), { signal, steps } = signalsOf(c, s, m);
  const { stopPct, targetPct, maxBars, stop, target } = s.exit;
  const sells = (s.exit.when ?? []).map((x) => condSeries(c, x, m, true));
  const range = stop?.t === 'atr' ? m.atr(stop.n) : null, high = target?.t === 'high' ? m.prevHigh(target.n) : null;
  const lowest = (from: number, to: number) => { let v = Infinity; for (let k = from; k <= to; k++) v = Math.min(v, c[k].low); return v; };
  /** null = sem stop; undefined = a estratégia tem stop, mas faltam candles para calcular. */
  const stopAt = (i: number, entry: number): number | null | undefined => {
    if (stopPct) return entry * (1 - stopPct / 100);
    if (!stop) return null;
    if (stop.t === 'atr') return range![i] == null ? undefined : entry - stop.k * range![i]!;
    const from = stop.t === 'setup' ? steps[i]?.[0] : i - stop.n + 1;
    return from == null || from < 0 ? undefined : lowest(from, i);
  };
  return {
    signal, steps, maxBars, stopAtClose: s.exit.stopAt === 'close',
    sell: c.map((_, i) => sells.some((a) => a[i])),
    targetAt: (i) => high?.[i] ?? null,
    levels(i, entry) {
      const sl = stopAt(i, entry);
      if (sl === undefined) return null;
      return { stop: sl, target: targetPct ? entry * (1 + targetPct / 100) : target?.t === 'r' && sl !== null ? entry + target.k * (entry - sl) : null };
    },
  };
}

/** Modelo pronto: a regra descrita em estudo/estrategia/criterios.md. */
export const EXAMPLE_STRATEGY: Strategy = {
  steps: [
    { conds: [{ t: 'touch_ma', ma: 'ema', n: 21, tolPct: 0.5 }, { t: 'above_ma', ma: 'sma', n: 200 }] },
    { conds: [{ t: 'rsi_turn_up', n: 14, from: 40, to: 50 }] },
    { conds: [{ t: 'break_ref_high' }, { t: 'volume_above', n: 20, mult: 1 }, { t: 'above_ma', ma: 'ema', n: 21 }, { t: 'above_ma', ma: 'sma', n: 200 }] },
  ],
  window: 10,
  exit: { stopPct: 4, targetPct: 8, maxBars: null },
};
export const EXAMPLE_NAME = 'Recuo na EMA 21 com rompimento';
