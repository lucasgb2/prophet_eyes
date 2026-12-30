/**
 * Teste de uma estratégia no histórico: as operações, a régua (entrar em qualquer dia com a mesma saída), o BOVA11 nas
 * mesmas datas, o placebo (preços embaralhados) e o veredito. Funções puras; os critérios estão fixados em
 * estudo/estrategia/criterios.md e mudar um número aqui exige registrar a mudança lá.
 */
import { simulate, type BacktestOpts, type Trade } from './backtest';
import { adjustSplits, type HistRow } from './cotahist';
import { strategySignals, warmup, type Strategy } from './strategy';
import type { Candle } from './types';

export const TEST_COST_PCT = 0.2;
export const MIN_TRADES = { symbol: 30, universe: 100 } as const;
export const EDGE_MIN_PP = 0.3;
export const PLACEBO = { symbolRuns: 200, universeRuns: 30, universePapers: 100, minRuns: 20, beats: 0.95 };
export const BOOT = 5000;
export const UNIVERSE = { minCandles: 252, top: 50 };
const MAX_TRADES_SHOWN = 200, MAX_POINTS = 300;

export type Paper = { symbol: string; candles: Candle[]; /** Candle em que o sinal pode valer (liquidez do dia). */ eligible: boolean[] };
export type Verdict = 'aprovada' | 'reprovada' | 'inconclusiva';
export type Criterion = { id: string; label: string; ok: boolean; detail: string };
export type TradeView = { symbol: string; entryTime: number; exitTime: number; entryPrice: number; exitPrice: number; retPct: number; edgePct: number; bovaPct: number | null; reason: string };

export type StrategyTest = {
  mode: 'symbol' | 'universe'; timeframe: string; market: string | null; symbol: string | null;
  papers: number; candles: number; from: number | null; to: number | null;
  n: number; winRate: number | null; meanPct: number | null; medianPct: number | null; payoff: number | null; profitFactor: number | null;
  totalReturnPct: number | null; buyHoldPct: number | null; maxDrawdownPct: number | null; exposurePct: number | null;
  ruler: { meanPct: number | null; edgePct: number | null; ciLow: number | null; ciHigh: number | null };
  /** `trades`: operações com BOVA11 nas mesmas datas; `holdPct`: BOVA11 comprado e segurado no período. */
  bova: { trades: number; edgePct: number | null; holdPct: number | null } | null;
  placebo: { runs: number; meanPct: number | null; beats: number | null };
  halves: { firstEdgePct: number | null; secondEdgePct: number | null; withoutBestYearEdgePct: number | null; bestYear: number | null };
  minTrades: number; criteria: Criterion[]; verdict: Verdict;
  trades: TradeView[]; series: { t: number; s: number; h: number; b: number | null }[];
};

// ---------------------------------------------------------------------------------------------------- números

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pctile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];
const brDayNo = (t: number) => Math.floor((t - 3 * 3600) / 86400);
const yearOf = (t: number) => new Date((t - 3 * 3600) * 1000).getUTCFullYear();
const monthOf = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 7);

/** Gerador pseudoaleatório com semente: o mesmo teste dá o mesmo resultado. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Preços embaralhados: cada candle vira um bloco de proporções; os blocos mudam de ordem e os preços são refeitos. */
export function shuffleCandles(c: Candle[], rand: () => number): Candle[] {
  if (c.length < 3) return c;
  const blocks = c.slice(1).map((x, i) => ({ gap: x.open / c[i].close, hi: x.high / x.open, lo: x.low / x.open, cl: x.close / x.open, volume: x.volume }));
  for (let i = blocks.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; }
  const out: Candle[] = [c[0]];
  let prev = c[0].close;
  blocks.forEach((b, k) => {
    const open = prev * b.gap, close = open * b.cl;
    out.push({ time: c[k + 1].time, open, high: open * b.hi, low: open * b.lo, close, volume: b.volume });
    prev = close;
  });
  return out;
}

/** Intervalo de 95% da média reamostrando grupos (meses) com reposição. */
export function bootstrapMean(groups: number[][], rand: () => number, draws = BOOT): [number, number] | null {
  const g = groups.filter((x) => x.length);
  if (g.length < 2) return null;
  const sums = g.map((x) => x.reduce((a, b) => a + b, 0)), cnts = g.map((x) => x.length);
  const out: number[] = [];
  for (let d = 0; d < draws; d++) {
    let s = 0, n = 0;
    for (let k = 0; k < g.length; k++) { const j = Math.floor(rand() * g.length); s += sums[j]; n += cnts[j]; }
    out.push(s / n);
  }
  out.sort((a, b) => a - b);
  return [pctile(out, 0.025), pctile(out, 0.975)];
}

// ---------------------------------------------------------------------------------------------------- operações

export function simOpts(s: Strategy): BacktestOpts {
  return { ids: [], mode: 'any', window: 1, exit: s.exit.maxBars != null ? 'bars' : 'opposite', bars: s.exit.maxBars ?? 0, stopPct: s.exit.stopPct, targetPct: s.exit.targetPct, costPct: TEST_COST_PCT };
}

/** Uma operação entrando na abertura do candle `e` e saindo pelas regras de saída (mesma conta de simulate, em %). */
export function tradeFrom(c: Candle[], e: number, o: BacktestOpts): number {
  const entry = c[e].open, cost = o.costPct / 100;
  const stop = o.stopPct ? entry * (1 - o.stopPct / 100) : null, target = o.targetPct ? entry * (1 + o.targetPct / 100) : null;
  const ret = (price: number) => (price / entry - 1 - cost) * 100;
  for (let i = e; i < c.length; i++) {
    if (stop !== null && c[i].low <= stop) return ret(Math.min(c[i].open, stop));
    if (target !== null && c[i].high >= target) return ret(Math.max(c[i].open, target));
    if (o.exit === 'bars' && i - e + 1 >= o.bars) return ret(i + 1 < c.length ? c[i + 1].open : c[i].close);
  }
  return ret(c[c.length - 1].close);
}

/** Operações da estratégia em um papel: sinal no fechamento (só nos candles elegíveis), compra na abertura seguinte. */
export function paperTrades(c: Candle[], s: Strategy, eligible?: boolean[]) {
  const sig = strategySignals(c, s).signal;
  const buy = sig.map((x, i) => x && (eligible ? eligible[i] : true));
  return simulate(c, buy, new Array<boolean>(c.length).fill(false), simOpts(s));
}

/** Média da régua (entrar em qualquer candle elegível, mesma saída) de cada ano, no papel. */
function rulerByYear(p: Paper, s: Strategy, o: BacktestOpts) {
  const w = warmup(s), acc = new Map<number, { sum: number; n: number }>();
  for (let e = Math.max(1, w + 1); e < p.candles.length; e++) {
    if (!p.eligible[e - 1]) continue;
    const y = yearOf(p.candles[e].time), r = tradeFrom(p.candles, e, o), a = acc.get(y) ?? acc.set(y, { sum: 0, n: 0 }).get(y)!;
    a.sum += r; a.n++;
  }
  return acc;
}

type Rec = TradeView & { month: string; year: number };

// ---------------------------------------------------------------------------------------------------- BOVA11

type BovaIndex = { byDay: Map<number, Candle>; first: Candle | null; last: Candle | null };
export function indexBova(c: Candle[] | null): BovaIndex | null {
  if (!c?.length) return null;
  return { byDay: new Map(c.map((x) => [brDayNo(x.time), x])), first: c[0], last: c[c.length - 1] };
}
/** Retorno do BOVA11 da abertura do dia da entrada ao fechamento do dia da saída (abertura, se a saída foi por prazo), em %. */
function bovaReturn(b: BovaIndex, t: Trade | { entryTime: number; exitTime: number; reason: string }): number | null {
  const a = b.byDay.get(brDayNo(t.entryTime)), z = b.byDay.get(brDayNo(t.exitTime));
  if (!a || !z) return null;
  const exit = t.reason === 'tempo' ? z.open : z.close;
  return (exit / a.open - 1 - TEST_COST_PCT / 100) * 100;
}

// ---------------------------------------------------------------------------------------------------- teste

type Opts = { timeframe: string; market?: string | null; symbol?: string | null; bova?: Candle[] | null };

function placeboMean(runs: number[][]): { runs: number; meanPct: number | null; sorted: number[] } {
  const v = runs.filter((r) => r.length).map((r) => mean(r)!);
  return { runs: v.length, meanPct: mean(v), sorted: [...v].sort((a, b) => a - b) };
}

/** Teste completo. `papers`: um papel (modo papel) ou todos os elegíveis (modo universo). */
export function testStrategy(papers: Paper[], s: Strategy, mode: 'symbol' | 'universe', o: Opts): StrategyTest {
  const sim = simOpts(s), bova = o.timeframe === '1d' ? indexBova(o.bova ?? null) : null;
  const recs: Rec[] = [];
  let candles = 0, from: number | null = null, to: number | null = null, single: ReturnType<typeof paperTrades> | null = null;
  const rulerAll: number[] = [];
  for (const p of papers) {
    if (!p.candles.length) continue;
    candles += p.candles.length;
    from = Math.min(from ?? Infinity, p.candles[0].time); to = Math.max(to ?? -Infinity, p.candles.at(-1)!.time);
    const res = paperTrades(p.candles, s, p.eligible);
    if (mode === 'symbol') single = res;
    const years = rulerByYear(p, s, sim);
    let sum = 0, cnt = 0; for (const a of years.values()) { sum += a.sum; cnt += a.n; }
    if (cnt) rulerAll.push(sum / cnt);
    for (const t of res.trades) {
      const y = yearOf(t.entryTime), a = years.get(y);
      const base = a ? a.sum / a.n : cnt ? sum / cnt : 0;
      recs.push({ symbol: p.symbol, entryTime: t.entryTime, exitTime: t.exitTime, entryPrice: t.entryPrice, exitPrice: t.exitPrice, retPct: t.retPct, edgePct: t.retPct - base,
        bovaPct: bova ? bovaReturn(bova, t) : null, reason: t.reason, month: monthOf(t.entryTime), year: y });
    }
  }
  recs.sort((a, b) => a.entryTime - b.entryTime);
  const n = recs.length, rets = recs.map((r) => r.retPct), edges = recs.map((r) => r.edgePct);
  const wins = rets.filter((x) => x > 0), losses = rets.filter((x) => x <= 0);
  const sumW = wins.reduce((a, b) => a + b, 0), sumL = -losses.reduce((a, b) => a + b, 0);
  const avgW = mean(wins), avgL = mean(losses);

  // intervalo da vantagem (meses de entrada reamostrados)
  const byMonth = new Map<string, number[]>();
  for (const r of recs) (byMonth.get(r.month) ?? byMonth.set(r.month, []).get(r.month)!).push(r.edgePct);
  const ci = bootstrapMean([...byMonth.values()], rng(20261229));

  // metades e melhor ano
  const half = n >> 1;
  const firstEdge = mean(edges.slice(0, half)), secondEdge = mean(edges.slice(half));
  const yearSum = new Map<number, number>();
  for (const r of recs) yearSum.set(r.year, (yearSum.get(r.year) ?? 0) + r.edgePct);
  const bestYear = [...yearSum].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const withoutBest = bestYear == null ? null : mean(recs.filter((r) => r.year !== bestYear).map((r) => r.edgePct));

  // BOVA11
  const bovaRecs = recs.filter((r) => r.bovaPct != null);
  const bovaEdge = mean(bovaRecs.map((r) => r.retPct - r.bovaPct!));
  const inRange = bova && from != null && to != null ? [...bova.byDay.values()].filter((x) => x.time >= from! && x.time <= to!).sort((a, b) => a.time - b.time) : [];
  const bovaHold = inRange.length > 1 ? (inRange.at(-1)!.close / inRange[0].open - 1) * 100 : null;

  // placebo
  const placeboRuns: number[][] = [];
  if (n && papers.length) {
    if (mode === 'symbol') {
      const p = papers[0];
      for (let r = 0; r < PLACEBO.symbolRuns; r++) placeboRuns.push(paperTrades(shuffleCandles(p.candles, rng(1000 + r)), s, p.eligible).trades.map((t) => t.retPct));
    } else {
      const step = Math.max(1, papers.length / PLACEBO.universePapers), pick = Array.from({ length: Math.min(papers.length, PLACEBO.universePapers) }, (_, k) => papers[Math.floor(k * step)]);
      for (let r = 0; r < PLACEBO.universeRuns; r++) {
        const all: number[] = [];
        pick.forEach((p, k) => { for (const t of paperTrades(shuffleCandles(p.candles, rng(7919 * (r + 1) + k)), s, p.eligible).trades) all.push(t.retPct); });
        placeboRuns.push(all);
      }
    }
  }
  const pl = placeboMean(placeboRuns), realMean = mean(rets);
  const beats = pl.runs >= PLACEBO.minRuns && realMean != null ? pl.sorted.filter((x) => x < realMean).length / pl.runs : null;

  const minTrades = MIN_TRADES[mode];
  const edgeMean = mean(edges);
  const fmt = (x: number | null, d = 2) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d).replace('.', ',')}`);
  const criteria: Criterion[] = [
    { id: 'media', label: 'Retorno líquido médio por operação maior que zero', ok: realMean != null && realMean > 0, detail: `${fmt(realMean)}% por operação` },
    { id: 'regua', label: `Vantagem média sobre a régua do papel de pelo menos ${fmt(EDGE_MIN_PP).replace('+', '')} ponto percentual`, ok: edgeMean != null && edgeMean >= EDGE_MIN_PP, detail: `${fmt(edgeMean)} p.p. por operação` },
    { id: 'intervalo', label: 'Intervalo de 95% da vantagem todo acima de zero', ok: ci != null && ci[0] > 0, detail: ci ? `de ${fmt(ci[0])} a ${fmt(ci[1])} p.p.` : 'poucos meses para calcular' },
    { id: 'placebo', label: `Média real maior que a de ${Math.round(PLACEBO.beats * 100)}% dos sorteios em preços embaralhados`, ok: beats != null && beats >= PLACEBO.beats,
      detail: beats == null ? 'poucos sorteios com operações' : `maior que ${Math.round(beats * 100)}% de ${pl.runs} sorteios (média deles ${fmt(pl.meanPct)}%)` },
    { id: 'metades', label: 'Vantagem positiva nas duas metades das operações e tirando o melhor ano',
      ok: firstEdge != null && secondEdge != null && firstEdge > 0 && secondEdge > 0 && withoutBest != null && withoutBest > 0,
      detail: `1ª metade ${fmt(firstEdge)}, 2ª ${fmt(secondEdge)}, sem ${bestYear ?? '—'}: ${fmt(withoutBest)} p.p.` },
  ];
  if (bova) criteria.push({ id: 'bova', label: 'Vantagem média sobre o BOVA11 nas mesmas datas maior que zero', ok: bovaEdge != null && bovaEdge > 0,
    detail: bovaRecs.length ? `${fmt(bovaEdge)} p.p. por operação (${bovaRecs.length} operações com BOVA11)` : 'sem candles do BOVA11 nessas datas' });
  const verdict: Verdict = n < minTrades ? 'inconclusiva' : criteria.every((c) => c.ok) ? 'aprovada' : 'reprovada';

  // série do resultado (só no modo papel, de um papel)
  const series: StrategyTest['series'] = [];
  if (mode === 'symbol' && single) {
    const c = papers[0].candles, step = Math.max(1, Math.ceil(c.length / MAX_POINTS));
    const b0 = bova?.byDay.get(brDayNo(c[0].time));
    let lastB = b0 ? 1 : null as number | null;
    for (let i = 0; i < c.length; i++) {
      const bc = bova?.byDay.get(brDayNo(c[i].time));
      if (bc && b0) lastB = bc.close / b0.open;
      if (i % step === 0 || i === c.length - 1) series.push({ t: c[i].time, s: single.equity[i], h: single.buyHold[i], b: lastB });
    }
  }

  return {
    mode, timeframe: o.timeframe, market: o.market ?? null, symbol: mode === 'symbol' ? o.symbol ?? papers[0]?.symbol ?? null : null,
    papers: papers.length, candles, from, to, n,
    winRate: n ? wins.length / n : null, meanPct: realMean, medianPct: median(rets), payoff: avgW != null && avgL != null && avgL < 0 ? avgW / -avgL : null, profitFactor: sumL > 0 ? sumW / sumL : null,
    totalReturnPct: single?.totalReturnPct ?? null, buyHoldPct: single?.buyHoldPct ?? null, maxDrawdownPct: single?.maxDrawdownPct ?? null, exposurePct: single?.exposurePct ?? null,
    ruler: { meanPct: mean(rulerAll), edgePct: edgeMean, ciLow: ci?.[0] ?? null, ciHigh: ci?.[1] ?? null },
    bova: bova ? { trades: bovaRecs.length, edgePct: bovaEdge, holdPct: bovaHold } : null,
    placebo: { runs: pl.runs, meanPct: pl.meanPct, beats },
    halves: { firstEdgePct: firstEdge, secondEdgePct: secondEdge, withoutBestYearEdgePct: withoutBest, bestYear },
    minTrades, criteria, verdict,
    trades: recs.slice(-MAX_TRADES_SHOWN).map(({ month: _m, year: _y, ...t }) => t),
    series,
  };
}

// ---------------------------------------------------------------------------------------------------- universo

export type UniverseRow = HistRow & { financial: number };

/**
 * Papéis do universo de teste: ações com 252 pregões ou mais, elegíveis em cada dia só se estiverem entre os 50 de maior
 * volume financeiro médio de 20 dias daquele dia (a lista é a do dia, não a de hoje). `bySymbol`: linhas em ordem de data.
 */
export function buildUniverse(bySymbol: Map<string, UniverseRow[]>, min = UNIVERSE.minCandles, top = UNIVERSE.top): Paper[] {
  type Item = { p: Paper; avg: number[] };
  const items: Item[] = [];
  for (const [symbol, rows] of bySymbol) {
    if (rows.length < min) continue;
    const { candles } = adjustSplits(rows);
    let sum = 0;
    const avg = rows.map((r, i) => { sum += r.financial - (i >= 20 ? rows[i - 20].financial : 0); return sum / 20; });
    items.push({ p: { symbol, candles, eligible: candles.map(() => false) }, avg });
  }
  const byDay = new Map<number, [Item, number][]>();
  for (const it of items) for (let i = min - 1; i < it.p.candles.length; i++) { const t = it.p.candles[i].time; (byDay.get(t) ?? byDay.set(t, []).get(t)!).push([it, i]); }
  for (const list of byDay.values()) for (const [it, i] of list.sort((a, b) => b[0].avg[b[1]] - a[0].avg[a[1]]).slice(0, top)) it.p.eligible[i] = true;
  return items.map((i) => i.p).filter((p) => p.eligible.some(Boolean));
}
