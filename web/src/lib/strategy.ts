/**
 * Estratégia: passos em ordem, cada passo com condições que valem no mesmo candle, janela máxima, e saída por stop,
 * alvo e/ou prazo. Funções puras. As definições exatas estão em estudo/estrategia/criterios.md; mudar o significado
 * de uma condição exige registrar a mudança lá. Só compra, e nunca envia ordens: este arquivo só lê candles.
 */
import { ema, INDICATORS, INDICATOR_IDS, rsi, sma, type IndicatorId, type Series } from './indicators';
import type { Candle } from './types';

export type MaKind = 'ema' | 'sma';
export type Cond =
  | { t: 'above_ma'; ma: MaKind; n: number }
  | { t: 'below_ma'; ma: MaKind; n: number }
  | { t: 'touch_ma'; ma: MaKind; n: number; tolPct: number }
  | { t: 'rsi_turn_up'; n: number; from: number; to: number }
  | { t: 'rsi_range'; n: number; from: number; to: number }
  | { t: 'rsi_cross_up'; n: number; level: number }
  | { t: 'volume_above'; n: number; mult: number }
  | { t: 'bullish' }
  | { t: 'break_high'; n: number }
  | { t: 'break_ref_high' }
  | { t: 'indicator'; id: IndicatorId };
export type CondType = Cond['t'];
export type Step = { conds: Cond[] };
export type Exit = { stopPct: number | null; targetPct: number | null; maxBars: number | null };
export type Strategy = { steps: Step[]; window: number; exit: Exit };

export const COND_TYPES: CondType[] = ['above_ma', 'below_ma', 'touch_ma', 'rsi_turn_up', 'rsi_range', 'rsi_cross_up', 'volume_above', 'bullish', 'break_high', 'break_ref_high', 'indicator'];
export const LIMITS = { steps: 5, condsPerStep: 6, conds: 15, window: 100 };

/** Condição nova, com valores iniciais comuns. */
export function newCond(t: CondType): Cond {
  switch (t) {
    case 'above_ma': case 'below_ma': return { t, ma: 'ema', n: 21 };
    case 'touch_ma': return { t, ma: 'ema', n: 21, tolPct: 0.5 };
    case 'rsi_turn_up': return { t, n: 14, from: 40, to: 50 };
    case 'rsi_range': return { t, n: 14, from: 40, to: 60 };
    case 'rsi_cross_up': return { t, n: 14, level: 30 };
    case 'volume_above': return { t, n: 20, mult: 1 };
    case 'break_high': return { t, n: 20 };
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
  switch (x.t) {
    case 'above_ma': case 'below_ma':
      return isMa(x.ma) && isInt(x.n, 2, 400) ? { t: x.t, ma: x.ma, n: x.n } : 'média inválida (use de 2 a 400 candles)';
    case 'touch_ma':
      return isMa(x.ma) && isInt(x.n, 2, 400) && isNum(x.tolPct, 0, 10) ? { t: 'touch_ma', ma: x.ma, n: x.n, tolPct: x.tolPct } : 'tolerância ou média inválida (tolerância de 0 a 10%)';
    case 'rsi_turn_up': case 'rsi_range':
      return isInt(x.n, 2, 100) && isNum(x.from, 0, 100) && isNum(x.to, 0, 100) && x.from <= x.to ? { t: x.t, n: x.n, from: x.from, to: x.to } : 'faixa do IFR inválida (de 0 a 100, o primeiro número não pode passar do segundo)';
    case 'rsi_cross_up':
      return isInt(x.n, 2, 100) && isNum(x.level, 0, 100) ? { t: 'rsi_cross_up', n: x.n, level: x.level } : 'nível do IFR inválido (0 a 100)';
    case 'volume_above':
      return isInt(x.n, 1, 400) && isNum(x.mult, 0.1, 20) ? { t: 'volume_above', n: x.n, mult: x.mult } : 'volume inválido (média de 1 a 400 candles, vezes de 0,1 a 20)';
    case 'bullish': return { t: 'bullish' };
    case 'break_high': return isInt(x.n, 1, 400) ? { t: 'break_high', n: x.n } : 'rompimento inválido (1 a 400 candles)';
    case 'break_ref_high': return { t: 'break_ref_high' };
    case 'indicator': return INDICATOR_IDS.includes(x.id) ? { t: 'indicator', id: x.id } : 'indicador desconhecido';
    default: return 'tipo de condição desconhecido';
  }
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
  const e = s.exit ?? {};
  const stopPct = e.stopPct ?? null, targetPct = e.targetPct ?? null, maxBars = e.maxBars ?? null;
  if (stopPct !== null && !isNum(stopPct, 0.1, 50)) return bad('stop loss de 0,1% a 50%');
  if (targetPct !== null && !isNum(targetPct, 0.1, 500)) return bad('stop gain de 0,1% a 500%');
  if (maxBars !== null && !isInt(maxBars, 1, 500)) return bad('prazo de 1 a 500 candles');
  if (stopPct === null && targetPct === null && maxBars === null) return bad('defina pelo menos uma saída: stop loss, stop gain ou prazo');
  return { ok: true, value: { steps, window: s.window, exit: { stopPct, targetPct, maxBars } } };
}

// ---------------------------------------------------------------------------------------------------- avaliação

const WARMUP: Partial<Record<IndicatorId, number>> = { sma200: 200, sma50: 50, adx: 30, macd: 35, bb: 20, donchian: 20, sma20: 20, ema21: 21, stoch: 20, obv: 20 };

/** Quantos candles os indicadores precisam antes de poderem dar sinal (a régua só vale a partir daí). */
export function warmup(s: Strategy): number {
  let w = 2;
  for (const st of s.steps) for (const c of st.conds) {
    const n = c.t === 'indicator' ? WARMUP[c.id] ?? 15 : 'n' in c ? c.n + (c.t.startsWith('rsi') ? 2 : 0) : 1;
    w = Math.max(w, n);
  }
  return w;
}

/** Séries compartilhadas entre condições (a mesma média não é calculada duas vezes). */
function memo(c: Candle[]) {
  const cache = new Map<string, unknown>();
  const closes = c.map((x) => x.close), volumes = c.map((x) => x.volume);
  const get = <T,>(key: string, make: () => T): T => (cache.has(key) ? (cache.get(key) as T) : (cache.set(key, make()), cache.get(key) as T));
  return {
    ma: (k: MaKind, n: number) => get<Series>(`${k}${n}`, () => (k === 'ema' ? ema(closes, n) : sma(closes, n))),
    rsi: (n: number) => get<Series>(`rsi${n}`, () => rsi(closes, n)),
    volAvg: (n: number) => get<Series>(`vol${n}`, () => sma(volumes, n)),
    signals: (id: IndicatorId) => get<number[]>(`sig${id}`, () => INDICATORS[id].signals(c)),
  };
}

/** Candles em que uma condição vale (as que dependem do passo anterior ficam para o encadeamento). */
function condSeries(c: Candle[], cond: Cond, m: ReturnType<typeof memo>): boolean[] {
  const n = c.length;
  switch (cond.t) {
    case 'above_ma': { const a = m.ma(cond.ma, cond.n); return c.map((x, i) => a[i] !== null && x.close > a[i]!); }
    case 'below_ma': { const a = m.ma(cond.ma, cond.n); return c.map((x, i) => a[i] !== null && x.close < a[i]!); }
    case 'touch_ma': {
      const a = m.ma(cond.ma, cond.n), t = cond.tolPct / 100;
      return c.map((x, i) => a[i] !== null && x.low <= a[i]! * (1 + t) && x.high >= a[i]! * (1 - t));
    }
    case 'rsi_turn_up': {
      const r = m.rsi(cond.n);
      return c.map((_, i) => i >= 2 && r[i] !== null && r[i - 1] !== null && r[i - 2] !== null
        && r[i]! > r[i - 1]! && r[i - 1]! <= r[i - 2]! && r[i - 1]! >= cond.from && r[i - 1]! <= cond.to);
    }
    case 'rsi_range': { const r = m.rsi(cond.n); return c.map((_, i) => r[i] !== null && r[i]! >= cond.from && r[i]! <= cond.to); }
    case 'rsi_cross_up': { const r = m.rsi(cond.n); return c.map((_, i) => i >= 1 && r[i] !== null && r[i - 1] !== null && r[i - 1]! < cond.level && r[i]! >= cond.level); }
    case 'volume_above': { const a = m.volAvg(cond.n); return c.map((x, i) => i >= 1 && a[i - 1] !== null && a[i - 1]! > 0 && x.volume > cond.mult * a[i - 1]!); }
    case 'bullish': return c.map((x) => x.close > x.open);
    case 'break_high': {
      const out = new Array<boolean>(n).fill(false);
      for (let i = cond.n; i < n; i++) { let hh = -Infinity; for (let k = i - cond.n; k < i; k++) hh = Math.max(hh, c[k].high); out[i] = c[i].close > hh; }
      return out;
    }
    case 'indicator': { const s = m.signals(cond.id); return c.map((_, i) => s[i] > 0); }
    case 'break_ref_high': return new Array<boolean>(n).fill(true); // conferido no encadeamento
  }
}

export type Signals = {
  /** Candles em que o sinal de compra sai (no fechamento deles). */
  signal: boolean[];
  /** Para cada sinal, o candle do primeiro passo (para mostrar de onde veio). */
  start: (number | null)[];
};

/**
 * Sinais de compra da estratégia. Só usa candles até o avaliado. Encadeamento: o candle de cada passo é o mais recente
 * em que o passo anterior se cumpriu (antes do candle atual, se o passo rompe a máxima desse candle). Sinais em
 * candles seguidos contam só o primeiro, e uma estratégia só dá novo sinal depois de o primeiro passo acontecer de novo.
 */
export function strategySignals(c: Candle[], s: Strategy): Signals {
  const n = c.length, m = memo(c);
  const signal = new Array<boolean>(n).fill(false), startOut = new Array<number | null>(n).fill(null);
  if (!n) return { signal, start: startOut };
  let end: boolean[] = [], start: number[] = [];
  s.steps.forEach((step, k) => {
    const needsRef = step.conds.some((x) => x.t === 'break_ref_high');
    const stat = step.conds.map((x) => condSeries(c, x, m));
    const ok = (i: number) => stat.every((a) => a[i]);
    const nextEnd = new Array<boolean>(n).fill(false), nextStart = new Array<number>(n).fill(-1);
    if (k === 0) {
      for (let i = 0; i < n; i++) if (ok(i)) { nextEnd[i] = true; nextStart[i] = i; }
    } else {
      // latest[j] = último candle até j em que o passo anterior se cumpriu
      const latest = new Array<number>(n).fill(-1);
      for (let j = 0, last = -1; j < n; j++) { if (end[j]) last = j; latest[j] = last; }
      for (let i = 0; i < n; i++) {
        const ref = needsRef ? (i > 0 ? latest[i - 1] : -1) : latest[i];
        if (ref < 0 || !ok(i)) continue;
        if (needsRef && !(c[i].close > c[ref].high)) continue;
        nextEnd[i] = true; nextStart[i] = start[ref];
      }
    }
    end = nextEnd; start = nextStart;
  });
  // "fresca" = cadeia completa, dentro da janela e com o primeiro passo depois do último sinal. Só o primeiro candle
  // de uma sequência de candles frescos dá sinal: um estado que dura vários candles avisa uma vez.
  let lastSignal = -1, prevFresh = false;
  for (let i = 0; i < n; i++) {
    const fresh = end[i] && i - start[i] <= s.window && start[i] > lastSignal;
    if (fresh && !prevFresh) { signal[i] = true; startOut[i] = start[i]; lastSignal = i; }
    prevFresh = fresh;
  }
  return { signal, start: startOut };
}

// ---------------------------------------------------------------------------------------------------- texto

const num = (x: number) => String(x).replace('.', ',');
const maName = (k: MaKind, n: number) => (k === 'ema' ? `EMA ${n}` : `média simples ${n}`);

export function describeCond(c: Cond, step: number): string {
  switch (c.t) {
    case 'above_ma': return `fechamento acima da ${maName(c.ma, c.n)}`;
    case 'below_ma': return `fechamento abaixo da ${maName(c.ma, c.n)}`;
    case 'touch_ma': return `a faixa do candle tocou na ${maName(c.ma, c.n)} (±${num(c.tolPct)}%)`;
    case 'rsi_turn_up': return `IFR ${c.n} virou para cima, com o ponto mais baixo entre ${num(c.from)} e ${num(c.to)}`;
    case 'rsi_range': return `IFR ${c.n} entre ${num(c.from)} e ${num(c.to)}`;
    case 'rsi_cross_up': return `IFR ${c.n} cruzou ${num(c.level)} para cima`;
    case 'volume_above': return `volume acima de ${num(c.mult)}× a média dos ${c.n} candles anteriores`;
    case 'bullish': return 'candle de alta (fechou acima da abertura)';
    case 'break_high': return `fechamento acima da máxima dos ${c.n} candles anteriores`;
    case 'break_ref_high': return `fechamento acima da máxima do candle do passo ${step - 1}`;
    case 'indicator': return `sinal de compra: ${INDICATORS[c.id].label}`;
  }
}

/** A estratégia em frases, para a tela e para o aviso. */
export function describeStrategy(s: Strategy): string[] {
  const lines = s.steps.map((st, k) => `Passo ${k + 1}: ${st.conds.map((c) => describeCond(c, k + 1)).join(' e ')}.`);
  if (s.steps.length > 1) lines.push(`Os passos acontecem nessa ordem, em até ${s.window} candles do primeiro ao último.`);
  const exit = [s.exit.stopPct != null ? `stop loss de ${num(s.exit.stopPct)}%` : null, s.exit.targetPct != null ? `stop gain de ${num(s.exit.targetPct)}%` : null, s.exit.maxBars != null ? `prazo de ${s.exit.maxBars} candles` : null].filter(Boolean);
  lines.push(`Sinal no fechamento do último passo; compra na abertura seguinte. Saída: ${exit.join(', ')}.`);
  return lines;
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
