/**
 * Conferência diária dos dados do Profit: compara o que a ponte gravou com o que o próprio Profit informa do dia e
 * com o yfinance e a brapi. Funções puras. Os limites estão gravados em estudo/conferencia-dados.md (antes de existir
 * dado para ajustá-los); mudar um número aqui exige registrar a mudança lá.
 */
import { aggregateMinutes, type Minute } from './rtd';
import type { Candle } from './types';

export type Verdict = 'ok' | 'atencao' | 'ruim' | 'sem_dados';
export const KINDS = ['gravacao', 'profit_dia', 'yf_5m', 'brapi_5m', 'yf_dia', 'brapi_dia'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  gravacao: 'Gravação do pregão', profit_dia: 'Minutos × dia do Profit', yf_5m: 'Candles de 5 min × yfinance',
  brapi_5m: 'Candles de 5 min × brapi', yf_dia: 'Dia do Profit × yfinance', brapi_dia: 'Dia do Profit × brapi',
};
export const VERDICT_LABEL: Record<Verdict, string> = { ok: 'ok', atencao: 'atenção', ruim: 'ruim', sem_dados: 'sem dados' };

export type Check = { kind: Kind; verdict: Verdict; detail: string; metrics: Record<string, number | string | null> };

/** Limites (estudo/conferencia-dados.md). */
export const LIMITS = {
  price: { ok: 0.0005, warn: 0.002 },
  volume: { ok: 0.02, warn: 0.1 },
  coverage: { ok: 0.95, warn: 0.8 },
  close: { okMed: 0.0002, okP95: 0.0015, warnMed: 0.001, warnP95: 0.005 },
  extreme: { ok: 0.0005, warn: 0.002 },
  ratio: { ok: [0.97, 1.03], warn: [0.85, 1.15] },
  minCommon: 10,
  openBy: 10 * 60 + 5, lastFrom: 17 * 60 + 50, openByWarn: 11 * 60, lastFromWarn: 17 * 60,
} as const;

const RANK: Record<Verdict, number> = { sem_dados: -1, ok: 0, atencao: 1, ruim: 2 };
/** O pior dos resultados que tiveram dados; sem nenhum, "sem dados". */
export function worst(vs: Verdict[]): Verdict {
  const w = vs.filter((v) => v !== 'sem_dados');
  return w.length ? w.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : 'sem_dados';
}

const upTo = (v: number, ok: number, warn: number): Verdict => (v <= ok ? 'ok' : v <= warn ? 'atencao' : 'ruim');
const rel = (a: number, b: number) => (b > 0 ? Math.abs(a / b - 1) : NaN);
const pc = (x: number, d = 2) => `${(x * 100).toFixed(d).replace('.', ',')}%`;
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const minuteOfDay = (t: number) => Math.floor((((t - 3 * 3600) % 86400) + 86400) % 86400 / 60);

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const median = (a: number[]) => quantile([...a].sort((x, y) => x - y), 0.5);

// ------------------------------------------------------------------ gravação

/** O Profit gravou o pregão inteiro? Olha o primeiro e o último minuto com candle. */
export function checkRecording(minutes: { time: number }[]): Check {
  if (!minutes.length) return { kind: 'gravacao', verdict: 'sem_dados', detail: 'nenhum minuto gravado neste dia (computador, Profit ou ponte desligados?)', metrics: { count: 0 } };
  const first = minuteOfDay(minutes[0].time), last = minuteOfDay(minutes[minutes.length - 1].time);
  const verdict: Verdict = first <= LIMITS.openBy && last >= LIMITS.lastFrom ? 'ok'
    : first <= LIMITS.openByWarn && last >= LIMITS.lastFromWarn ? 'atencao' : 'ruim';
  let gap = 0;
  for (let i = 1; i < minutes.length; i++) gap = Math.max(gap, Math.round((minutes[i].time - minutes[i - 1].time) / 60) - 1);
  return {
    kind: 'gravacao', verdict, metrics: { first: hhmm(first), last: hhmm(last), count: minutes.length, longestGapMin: gap },
    detail: `gravou de ${hhmm(first)} a ${hhmm(last)} (${minutes.length} minutos com negócio; maior intervalo sem candle: ${gap} min)${verdict === 'ok' ? '' : ' — esperado: de 10:05 ou antes até 17:50 ou depois'}`,
  };
}

// ------------------------------------------------------------------ minutos × dia do próprio Profit

export type DaySnap = { open: number; high: number; low: number; close: number; qty: number };

/** Candles de minuto gravados × valores do dia que o Profit informa (ABE, MAX, MIN, ULT, QTT). */
export function checkProfitDay(minutes: Minute[], day: DaySnap): Check {
  const candles = aggregateMinutes(minutes, '1m');
  if (!candles.length) return { kind: 'profit_dia', verdict: 'sem_dados', detail: 'sem minutos gravados para comparar', metrics: {} };
  const high = rel(Math.max(...candles.map((c) => c.high)), day.high), low = rel(Math.min(...candles.map((c) => c.low)), day.low);
  const close = rel(candles[candles.length - 1].close, day.close);
  const startedOnTime = minuteOfDay(candles[0].time) <= LIMITS.openBy;
  const open = startedOnTime ? rel(candles[0].open, day.open) : null; // se a ponte entrou tarde, o 1º preço gravado não é a abertura
  const volume = rel(candles.reduce((s, c) => s + c.volume, 0), day.qty);
  const price = [high, low, close, ...(open == null ? [] : [open])];
  const verdict = worst([...price.map((x) => (Number.isFinite(x) ? upTo(x, LIMITS.price.ok, LIMITS.price.warn) : 'sem_dados' as Verdict)),
    Number.isFinite(volume) ? upTo(volume, LIMITS.volume.ok, LIMITS.volume.warn) : 'sem_dados']);
  return {
    kind: 'profit_dia', verdict, metrics: { high, low, close, open, volume },
    detail: `máxima ${pc(high)} · mínima ${pc(low)} · último ${pc(close)} · ${open == null ? 'abertura não conferida (ponte entrou depois das 10:05)' : `abertura ${pc(open)}`} · volume ${pc(volume)} de diferença`,
  };
}

// ------------------------------------------------------------------ candles de 5 min × fonte externa

export type Cmp = {
  profit: number; ref: number; matched: number; coverage: number;
  closeMed: number; closeP95: number; highMed: number; lowMed: number; volRatio: number | null;
};

/** Alinha pelo horário de início do candle. Diferenças em fração (0,001 = 0,1%). */
export function compareCandles(profit: Candle[], ref: Candle[]): Cmp {
  const mine = new Map(profit.map((c) => [c.time, c]));
  const close: number[] = [], high: number[] = [], low: number[] = [], ratio: number[] = [];
  for (const r of ref) {
    const p = mine.get(r.time);
    if (!p) continue;
    close.push(rel(p.close, r.close)); high.push(rel(p.high, r.high)); low.push(rel(p.low, r.low));
    if (p.volume > 0 && r.volume > 0) ratio.push(p.volume / r.volume);
  }
  const sorted = [...close].sort((a, b) => a - b);
  return {
    profit: profit.length, ref: ref.length, matched: close.length, coverage: ref.length ? close.length / ref.length : 0,
    closeMed: median(close), closeP95: quantile(sorted, 0.95), highMed: median(high), lowMed: median(low), volRatio: ratio.length ? median(ratio) : null,
  };
}

export function checkCandles(kind: 'yf_5m' | 'brapi_5m', c: Cmp): Check {
  const metrics = { ...c };
  if (c.matched < LIMITS.minCommon) {
    return { kind, verdict: 'sem_dados', metrics, detail: `só ${c.matched} candle(s) em comum (a fonte tem ${c.ref}, o Profit ${c.profit}): pouco para comparar` };
  }
  const { close: L } = LIMITS;
  const parts: Verdict[] = [
    c.coverage >= LIMITS.coverage.ok ? 'ok' : c.coverage >= LIMITS.coverage.warn ? 'atencao' : 'ruim',
    c.closeMed <= L.okMed && c.closeP95 <= L.okP95 ? 'ok' : c.closeMed <= L.warnMed && c.closeP95 <= L.warnP95 ? 'atencao' : 'ruim',
    upTo(c.highMed, LIMITS.extreme.ok, LIMITS.extreme.warn), upTo(c.lowMed, LIMITS.extreme.ok, LIMITS.extreme.warn),
  ];
  if (c.volRatio != null) {
    const [lo, hi] = LIMITS.ratio.ok, [wlo, whi] = LIMITS.ratio.warn;
    parts.push(c.volRatio >= lo && c.volRatio <= hi ? 'ok' : c.volRatio >= wlo && c.volRatio <= whi ? 'atencao' : 'ruim');
  }
  return {
    kind, verdict: worst(parts), metrics,
    detail: `${pc(c.coverage, 0)} dos ${c.ref} candles da fonte · fechamento: mediana ${pc(c.closeMed)}, p95 ${pc(c.closeP95)} · máxima ${pc(c.highMed)} · mínima ${pc(c.lowMed)} · volume ×${c.volRatio == null ? '—' : c.volRatio.toFixed(2).replace('.', ',')}`,
  };
}

// ------------------------------------------------------------------ dia do Profit × candle diário da fonte

export function checkDay(kind: 'yf_dia' | 'brapi_dia', p: DaySnap, ref: Candle): Check {
  const open = rel(p.open, ref.open), high = rel(p.high, ref.high), low = rel(p.low, ref.low), close = rel(p.close, ref.close);
  const volume = ref.volume > 0 ? rel(p.qty, ref.volume) : null;
  const verdict = worst([open, high, low, close].map((x) => (Number.isFinite(x) ? upTo(x, LIMITS.price.ok, LIMITS.price.warn) : 'sem_dados' as Verdict))
    .concat(volume == null ? [] : [upTo(volume, LIMITS.volume.ok, LIMITS.volume.warn)]));
  return {
    kind, verdict, metrics: { open, high, low, close, volume },
    detail: `abertura ${pc(open)} · máxima ${pc(high)} · mínima ${pc(low)} · fechamento ${pc(close)} · volume ${volume == null ? 'a fonte não informa' : `${pc(volume)} de diferença`}`,
  };
}

export const missingSource = (kind: Kind, why: string): Check => ({ kind, verdict: 'sem_dados', detail: why, metrics: {} });

export type BadGroup = { day: string; symbol: string; checks: { kind: string; detail: string }[] };
const brDate = (day: string) => day.split('-').reverse().join('/');

/**
 * Texto do aviso do Telegram para os papéis/dias cuja conferência deu "ruim". Só lista o que deu ruim (o resto o
 * usuário vê na aba Estudos) e cabe no limite de 4096 caracteres do Telegram.
 */
export function badMessage(groups: BadGroup[]): string {
  const order = (k: string) => { const i = (KINDS as readonly string[]).indexOf(k); return i < 0 ? 99 : i; };
  const blocks = groups.map((g) => [
    `${brDate(g.day)} · ${g.symbol}`,
    ...[...g.checks].sort((a, b) => order(a.kind) - order(b.kind)).map((c) => `• ${KIND_LABEL[c.kind as Kind] ?? c.kind}: ${c.detail.length > 280 ? `${c.detail.slice(0, 277)}...` : c.detail}`),
  ].join('\n'));
  const head = '⚠️ Dados do Profit com problema na conferência';
  const tail = 'Esse dia fica fora dos estudos com dados do Profit. Detalhes: aba Estudos › Dados do Profit.';
  let body = '', shown = 0;
  for (const b of blocks) {
    if (head.length + body.length + b.length + tail.length + 60 > 4000) break;
    body += `\n\n${b}`; shown++;
  }
  const more = blocks.length - shown;
  return `${head}${body}${more > 0 ? `\n\n(e mais ${more} dia/papel; veja na aba Estudos)` : ''}\n\n${tail}`;
}
