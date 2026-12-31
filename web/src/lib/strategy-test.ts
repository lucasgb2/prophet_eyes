/**
 * Teste de uma estratégia no histórico: as operações, a régua (o mesmo tempo comprado, sem a estratégia), o placebo (preços
 * embaralhados) e o veredito. O BOVA11 nas mesmas datas é só informação. Funções puras; os critérios estão fixados em
 * estudo/estrategia/criterios.md e mudar um número aqui exige registrar a mudança lá.
 */
import { DEFAULT_OPTS, simulate, type BacktestOpts, type Trade } from './backtest';
import { adjustSplits, type HistRow } from './cotahist';
import { PERIOD_S } from './next-candle';
import { brDay, cdiBetween, type Series as Rates } from './performance';
import { brDayNo, strategyPlan, warmup, type Strategy } from './strategy';
import type { Candle, Timeframe } from './types';

/** Versão do teste: um resultado de versão antiga usa outra régua e não autoriza aviso. */
export const TEST_VERSION = 3;
export const TEST_COST_PCT = 0.2;
export const MIN_TRADES = { symbol: 30, universe: 100 } as const;
export const EDGE_MIN_PP = 0.3;
export const PLACEBO = { symbolRuns: 200, universeRuns: 30, universePapers: 100, minRuns: 20, beats: 0.95 };
export const BOOT = 5000;
export const UNIVERSE = { minCandles: 252, top: 50, maxGapDays: 15 };
/**
 * Histórico de um papel. `minCandles`: menos que isto nem roda. `minDays`: menos que isto cobre uma fase só do mercado, e o
 * teste sai inconclusivo. `fewCandles`: com menos que isto, nem a estratégia pronta mais ativa (setup 9.1, umas 12 operações
 * a cada 252 candles) costuma juntar 30 operações.
 */
export const HISTORY = { minCandles: 60, minDays: 365, fewCandles: 600 };
/** Parte dos testes que passou em todos os critérios em preços sorteados, onde não há nada a explorar: 18 de 6.000, no diário desde 2012 (estudo/estrategia/criterios.md, item 23). */
export const LUCK = 0.003;
const MAX_TRADES_SHOWN = 200, MAX_POINTS = 300;

export type Paper = { symbol: string; candles: Candle[]; /** Candle em que o sinal pode valer (liquidez do dia). */ eligible: boolean[] };
export type Verdict = 'aprovada' | 'reprovada' | 'inconclusiva';
export type Criterion = { id: string; label: string; ok: boolean; detail: string };
export type TradeView = { symbol: string; entryTime: number; exitTime: number; entryPrice: number; exitPrice: number; retPct: number; edgePct: number; bovaPct: number | null; bars: number; reason: string };

export type StrategyTest = {
  v: number;
  mode: 'symbol' | 'universe'; timeframe: string; market: string | null; symbol: string | null;
  papers: number; candles: number; from: number | null; to: number | null;
  n: number; winRate: number | null; meanPct: number | null; medianPct: number | null; payoff: number | null; profitFactor: number | null;
  /** Duração média das operações, em candles, e quantas um papel dá por ano. */
  avgBars: number | null; perPaperYear: number | null;
  /** Operações ainda abertas no fim, contadas pelo último fechamento. */
  openAtEnd: number;
  totalReturnPct: number | null; buyHoldPct: number | null; maxDrawdownPct: number | null; exposurePct: number | null;
  /** `meanPct`: o que a régua rendeu nas mesmas condições. `notAbove`: parte das reamostragens em que a vantagem some. */
  ruler: { meanPct: number | null; edgePct: number | null; ciLow: number | null; ciHigh: number | null; notAbove: number | null };
  /** Só informa, não entra no veredito. `trades`: operações com BOVA11 nas mesmas datas; `holdPct`: BOVA11 comprado e segurado no período; `from`: o primeiro candle dele. */
  bova: { trades: number; edgePct: number | null; holdPct: number | null; from?: number | null } | null;
  /**
   * Só informa: o CDI dos mesmos dias, em média por operação e, em um papel, juntando todas. null: fora da B3, ou sem a série do Banco Central.
   * Testes de antes de 31/12/2026 não têm.
   */
  cdi?: { meanPct: number; totalPct: number | null } | null;
  placebo: { runs: number; meanPct: number | null; beats: number | null };
  halves: { firstEdgePct: number | null; secondEdgePct: number | null; withoutBestYearEdgePct: number | null; bestYear: number | null };
  years: { year: number; n: number; meanPct: number; edgePct: number }[];
  /** Operações de cada papel, para escolher um no gráfico. Sem o resultado: com poucas por papel, ele seria só sorte. */
  byPaper: { symbol: string; n: number }[];
  minTrades: number; criteria: Criterion[]; verdict: Verdict;
  trades: TradeView[];
  /** Modo papel: patrimônio da estratégia, do papel e do BOVA11 segurados (1 = início). */
  series: { t: number; s: number; h: number; b: number | null }[];
  /** Modo universo: soma dos resultados (%), na ordem das saídas, da estratégia e da régua. */
  sums: { t: number; s: number; r: number }[];
};

// ---------------------------------------------------------------------------------------------------- dados de um papel

/** O que há de um papel para testar, antes de rodar. */
export type PaperData = {
  candles: number; from: number | null; to: number | null;
  /** Parte dos candles que veio sem volume. */
  noVolume: number;
  /** none: não dá para testar; short: menos de um ano; few: poucos candles; ended: os candles pararam há semanas. */
  level: 'none' | 'short' | 'few' | 'ended' | 'ok';
  /** Papel da B3 que mudou de código: os códigos antigos e o atual, se não for o pedido. */
  before?: string[]; now?: string;
};
export function paperData(c: Candle[], tf: Timeframe, nowS = Date.now() / 1000): PaperData {
  const from = c[0]?.time ?? null, to = c.at(-1)?.time ?? null;
  const level = c.length < HISTORY.minCandles ? 'none' : isShort(from, to) ? 'short' : c.length < HISTORY.fewCandles ? 'few'
    : nowS - to! > UNIVERSE.maxGapDays * 86400 + 2 * PERIOD_S[tf] ? 'ended' : 'ok';
  return { candles: c.length, from, to, noVolume: c.length ? c.filter((x) => !(x.volume > 0)).length / c.length : 0, level };
}
/**
 * Quantas operações a regra deve dar em `candles` candles do diário, pela frequência dela nas ações da B3 (operações por ano em
 * cada papel). Em outros timeframes a conta não vale: stop, alvo e variação em % levam outro número de candles para acontecer.
 */
export const expectedTrades = (s: Strategy, perPaperYear: number, candles: number) => (Math.max(0, candles - warmup(s)) * perPaperYear) / 252;
/** Menos de um ano de histórico: uma fase só do mercado. */
export const isShort = (from: number | null, to: number | null) => from == null || to == null || to - from < HISTORY.minDays * 86400;

// ---------------------------------------------------------------------------------------------------- números

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pctile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];
const yearOf = (t: number) => new Date((t - 3 * 3600) * 1000).getUTCFullYear();
const monthOf = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 7);

/** Gerador pseudoaleatório com semente: o mesmo teste dá o mesmo resultado. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Preços embaralhados: cada candle vira um bloco de proporções; os blocos mudam de ordem e os preços são refeitos.
 * `drift` multiplica cada passo, para trocar a tendência própria do papel por outra.
 */
export function shuffleCandles(c: Candle[], rand: () => number, drift = 1): Candle[] {
  if (c.length < 3) return c;
  const blocks = c.slice(1).map((x, i) => ({ gap: (x.open / c[i].close) * drift, hi: x.high / x.open, lo: x.low / x.open, cl: x.close / x.open, volume: x.volume }));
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

/** Intervalo de 95% da média reamostrando grupos (meses) com reposição, e a parte das reamostragens sem ganho. */
export function bootstrapMean(groups: number[][], rand: () => number, draws = BOOT): { low: number; high: number; notAbove: number } | null {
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
  return { low: pctile(out, 0.025), high: pctile(out, 0.975), notAbove: out.filter((x) => x <= 0).length / out.length };
}

// ---------------------------------------------------------------------------------------------------- operações

const OPTS: BacktestOpts = { ...DEFAULT_OPTS, costPct: TEST_COST_PCT };

/** Operações da estratégia em um papel: sinal no fechamento (só nos candles elegíveis), compra na abertura seguinte. */
export function paperTrades(c: Candle[], s: Strategy, eligible?: boolean[], market: Candle[] | null = null) {
  const plan = strategyPlan(c, s, market);
  const buy = eligible ? plan.signal.map((x, i) => x && eligible[i]) : plan.signal;
  return { ...simulate(c, buy, plan.sell, OPTS, plan), steps: plan.steps };
}

/** Quanto renderia o mesmo tempo comprado sem a estratégia, em %, já com o custo. */
type Ruler = (t: Trade) => number;
/** Saiu na abertura do candle (por prazo ou por condição de venda), e não dentro dele. */
const atOpen = (t: { reason: string }) => t.reason === 'tempo' || t.reason === 'sinal contrário';

/** Régua do papel: comprar em qualquer candle elegível a partir de `start` e segurar pelo mesmo número de candles. */
export function spanRuler(p: Paper, start: number): Ruler {
  const cache = new Map<string, number>(), c = p.candles;
  return (t) => {
    const span = t.exitIdx - t.entryIdx, open = atOpen(t), key = `${span}|${open}`;
    let v = cache.get(key);
    if (v === undefined) {
      let sum = 0, n = 0;
      for (let e = start; e + span < c.length; e++) if (p.eligible[e - 1]) { sum += (open ? c[e + span].open : c[e + span].close) / c[e].open - 1; n++; }
      cache.set(key, (v = (sum / n) * 100 - TEST_COST_PCT));
    }
    return v;
  };
}

/** Régua do universo: comprar todas as ações elegíveis na mesma abertura e vender no mesmo dia da operação. */
export function sameDayRuler(papers: Paper[]): Ruler {
  type At = { c: Candle[]; days: number[]; i: number };
  const entries = new Map<number, At[]>(), cache = new Map<string, number>();
  for (const { candles: c, eligible } of papers) {
    const days = c.map((x) => brDayNo(x.time));
    for (let i = 1; i < c.length; i++) if (eligible[i - 1]) (entries.get(days[i]) ?? entries.set(days[i], []).get(days[i])!).push({ c, days, i });
  }
  return (t) => {
    const from = brDayNo(t.entryTime), to = brDayNo(t.exitTime), open = atOpen(t), key = `${from}|${to}|${open}`;
    let v = cache.get(key);
    if (v === undefined) {
      const list = entries.get(from)!;
      let sum = 0;
      for (const { c, days, i } of list) {
        let j = i;
        while (j + 1 < days.length && days[j + 1] <= to) j++; // sem negócio no dia da saída: vale o último fechamento
        sum += (open && days[j] === to ? c[j].open : c[j].close) / c[i].open - 1;
      }
      cache.set(key, (v = (sum / list.length) * 100 - TEST_COST_PCT));
    }
    return v;
  };
}

type Rec = TradeView & { month: string; year: number; basePct: number; cdi: number | null };

// ---------------------------------------------------------------------------------------------------- BOVA11

type BovaIndex = Map<number, Candle>;
const indexBova = (c: Candle[] | null | undefined): BovaIndex | null => (c?.length ? new Map(c.map((x) => [brDayNo(x.time), x])) : null);
/** Retorno do BOVA11 da abertura do dia da entrada ao fechamento do dia da saída (abertura, se a operação saiu nela), em %. */
function bovaReturn(b: BovaIndex, t: Trade): number | null {
  const a = b.get(brDayNo(t.entryTime)), z = b.get(brDayNo(t.exitTime));
  return a && z ? ((atOpen(t) ? z.open : z.close) / a.open - 1) * 100 - TEST_COST_PCT : null;
}

// ---------------------------------------------------------------------------------------------------- placebo

/** Retorno médio de um candle para o outro (1,001 = 0,1%), juntando os papéis. */
export const meanStep = (papers: Paper[]) => {
  let sum = 0, n = 0;
  for (const { candles: c } of papers) for (let i = 1; i < c.length; i++) { sum += c[i].close / c[i - 1].close; n++; }
  return n ? sum / n : 1;
};

/**
 * Média por operação da estratégia em cada sorteio de preços embaralhados. No universo, cada papel fica com o retorno médio
 * diário de todos: senão, uma regra de tendência acharia nos sorteios os papéis que subiram no período inteiro.
 */
function* placeboMeans(papers: Paper[], s: Strategy, mode: 'symbol' | 'universe', market: Candle[] | null): Generator<void, number[]> {
  const run = (p: Paper, seed: number, drift = 1) => paperTrades(shuffleCandles(p.candles, rng(seed), drift), s, p.eligible, market).trades.map((t) => t.retPct);
  const runs: number[][] = [];
  if (mode === 'symbol') for (let r = 0; r < PLACEBO.symbolRuns; r++) { runs.push(run(papers[0], 1000 + r)); yield; }
  else {
    const all = meanStep(papers), step = Math.max(1, papers.length / PLACEBO.universePapers);
    const pick = Array.from({ length: Math.min(papers.length, PLACEBO.universePapers) }, (_, k) => papers[Math.floor(k * step)]).map((p) => ({ p, drift: all / meanStep([p]) }));
    for (let r = 0; r < PLACEBO.universeRuns; r++) {
      const rets: number[] = [];
      for (const [k, { p, drift }] of pick.entries()) { rets.push(...run(p, 7919 * (r + 1) + k, drift)); yield; }
      runs.push(rets);
    }
  }
  return runs.filter((r) => r.length).map((r) => mean(r)!);
}

// ---------------------------------------------------------------------------------------------------- teste

/** `bova`: diário do BOVA11 (comparação e condições que olham o mercado). `cdi`: taxa de cada dia. `placebo: false` pula os sorteios (só para estudos). */
type Opts = { timeframe: string; market?: string | null; symbol?: string | null; bova?: Candle[] | null; cdi?: Rates | null; placebo?: boolean };

/** Teste completo. `papers`: um papel (modo papel) ou todos os elegíveis (modo universo). */
export function testStrategy(papers: Paper[], s: Strategy, mode: 'symbol' | 'universe', o: Opts): StrategyTest {
  const run = steps(papers, s, mode, o);
  for (;;) { const r = run.next(); if (r.done) return r.value; }
}

const TURN_MS = 25;
/** O mesmo teste, soltando o processo a cada 25 ms: no histórico longo a conta leva segundos, e o app continua atendendo as outras telas. */
export async function testStrategyInTurns(papers: Paper[], s: Strategy, mode: 'symbol' | 'universe', o: Opts): Promise<StrategyTest> {
  const run = steps(papers, s, mode, o);
  for (let since = performance.now();;) {
    const r = run.next();
    if (r.done) return r.value;
    if (performance.now() - since > TURN_MS) { await new Promise((go) => setImmediate(go)); since = performance.now(); }
  }
}

/** A conta em si; cada `yield` é um ponto em que dá para parar um pouco. */
function* steps(papers: Paper[], s: Strategy, mode: 'symbol' | 'universe', o: Opts): Generator<void, StrategyTest> {
  const market = o.timeframe === '1d' ? o.bova ?? null : null, bova = indexBova(market);
  const day = mode === 'universe' ? sameDayRuler(papers) : null;
  const recs: Rec[] = [];
  let candles = 0, from: number | null = null, to: number | null = null, single: ReturnType<typeof paperTrades> | null = null;
  for (const p of papers) {
    if (!p.candles.length) continue;
    candles += p.candles.length;
    from = Math.min(from ?? Infinity, p.candles[0].time); to = Math.max(to ?? -Infinity, p.candles.at(-1)!.time);
    const res = paperTrades(p.candles, s, p.eligible, market);
    if (mode === 'symbol') single = res;
    const ruler = day ?? spanRuler(p, Math.max(1, Math.min(warmup(s), res.trades[0]?.entryIdx ?? Infinity)));
    for (const t of res.trades) {
      const basePct = ruler(t);
      recs.push({ symbol: p.symbol, entryTime: t.entryTime, exitTime: t.exitTime, entryPrice: t.entryPrice, exitPrice: t.exitPrice, retPct: t.retPct, basePct, edgePct: t.retPct - basePct,
        bovaPct: bova ? bovaReturn(bova, t) : null, bars: t.bars, reason: t.reason, month: monthOf(t.entryTime), year: yearOf(t.entryTime), cdi: o.cdi ? cdiBetween(o.cdi, brDay(t.entryTime), brDay(t.exitTime)) : null });
    }
    yield;
  }
  recs.sort((a, b) => a.entryTime - b.entryTime);
  const n = recs.length, rets = recs.map((r) => r.retPct), edges = recs.map((r) => r.edgePct);
  const wins = rets.filter((x) => x > 0), losses = rets.filter((x) => x <= 0);
  const sumW = wins.reduce((a, b) => a + b, 0), sumL = -losses.reduce((a, b) => a + b, 0);
  const avgW = mean(wins), avgL = mean(losses);
  const group = <K,>(key: (r: Rec) => K) => { const g = new Map<K, Rec[]>(); for (const r of recs) (g.get(key(r)) ?? g.set(key(r), []).get(key(r))!).push(r); return g; };

  // intervalo da vantagem (meses de entrada reamostrados)
  const ci = bootstrapMean([...group((r) => r.month).values()].map((g) => g.map((r) => r.edgePct)), rng(20261229));

  // metades, anos e melhor ano (o que mais somou vantagem)
  const half = n >> 1;
  const firstEdge = mean(edges.slice(0, half)), secondEdge = mean(edges.slice(half));
  const years = [...group((r) => r.year)].map(([year, g]) => ({ year, n: g.length, meanPct: mean(g.map((r) => r.retPct))!, edgePct: mean(g.map((r) => r.edgePct))! })).sort((a, b) => a.year - b.year);
  const bestYear = years.reduce<(typeof years)[number] | null>((a, y) => (!a || y.edgePct * y.n > a.edgePct * a.n ? y : a), null)?.year ?? null;
  const withoutBest = bestYear == null ? null : mean(recs.filter((r) => r.year !== bestYear).map((r) => r.edgePct));

  // BOVA11
  const bovaRecs = recs.filter((r) => r.bovaPct != null);
  const bovaEdge = mean(bovaRecs.map((r) => r.retPct - r.bovaPct!));
  const inRange = bova && from != null && to != null ? [...bova.values()].filter((x) => x.time >= from! && x.time <= to!).sort((a, b) => a.time - b.time) : [];
  const bovaHold = inRange.length > 1 ? (inRange.at(-1)!.close / inRange[0].open - 1) * 100 : null;

  // CDI: só se a série cobre todas as operações
  const cdis = recs.flatMap((r) => r.cdi ?? []), cdi = n && cdis.length === n ? { meanPct: mean(cdis)! * 100, totalPct: single && (cdis.reduce((a, x) => a * (1 + x), 1) - 1) * 100 } : null;

  // placebo
  const pl = n && o.placebo !== false ? yield* placeboMeans(papers, s, mode, market) : [], plMean = mean(pl), realMean = mean(rets);
  const beats = pl.length >= PLACEBO.minRuns && realMean != null ? pl.filter((x) => x < realMean).length / pl.length : null;

  const minTrades = MIN_TRADES[mode];
  const edgeMean = mean(edges);
  const fmt = (x: number | null, d = 2) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(d).replace('.', ',')}`);
  const criteria: Criterion[] = [
    { id: 'media', label: 'Retorno líquido médio por operação maior que zero', ok: realMean != null && realMean > 0, detail: `${fmt(realMean)}% por operação` },
    { id: 'regua', label: `Vantagem média de pelo menos ${fmt(EDGE_MIN_PP).replace('+', '')} ponto percentual sobre ${mode === 'universe' ? 'comprar todas as ações líquidas nas mesmas datas' : 'comprar o papel em qualquer dia, pelo mesmo tempo'}`, ok: edgeMean != null && edgeMean >= EDGE_MIN_PP, detail: `${fmt(edgeMean)} p.p. por operação` },
    { id: 'intervalo', label: 'Intervalo de 95% da vantagem todo acima de zero', ok: ci != null && ci.low > 0, detail: ci ? `de ${fmt(ci.low)} a ${fmt(ci.high)} p.p.` : 'poucos meses para calcular' },
    { id: 'placebo', label: `Média real maior que a de ${Math.round(PLACEBO.beats * 100)}% dos sorteios em preços embaralhados`, ok: beats != null && beats >= PLACEBO.beats,
      detail: beats == null ? 'poucos sorteios com operações' : `maior que ${Math.round(beats * 100)}% de ${pl.length} sorteios (média deles ${fmt(plMean)}%)` },
    { id: 'metades', label: 'Vantagem positiva nas duas metades das operações e tirando o melhor ano',
      ok: firstEdge != null && secondEdge != null && firstEdge > 0 && secondEdge > 0 && withoutBest != null && withoutBest > 0,
      detail: `1ª metade ${fmt(firstEdge)}, 2ª ${fmt(secondEdge)}, sem ${bestYear ?? '—'}: ${fmt(withoutBest)} p.p.` },
  ];
  const verdict: Verdict = n < minTrades || (mode === 'symbol' && isShort(from, to)) ? 'inconclusiva' : criteria.every((c) => c.ok) ? 'aprovada' : 'reprovada';

  // curva do resultado: patrimônio (um papel) ou soma das operações (universo)
  const thin = <T,>(a: T[]) => { const step = Math.max(1, Math.ceil(a.length / MAX_POINTS)); return a.filter((_, i) => i % step === 0 || i === a.length - 1); };
  let series: StrategyTest['series'] = [], sums: StrategyTest['sums'] = [];
  if (single) {
    // o BOVA11 parte de 1 no primeiro pregão em que os dois existem (o papel pode ter candles mais antigos)
    const { equity, buyHold } = single, bovaOn = (c: Candle) => bova?.get(brDayNo(c.time)), first = papers[0].candles.find(bovaOn), b0 = first && bovaOn(first);
    let b: number | null = null;
    series = thin(papers[0].candles.map((x, i) => {
      const bc = bovaOn(x);
      if (bc && b0) b = bc.close / b0.open;
      return { t: x.time, s: equity[i], h: buyHold[i], b };
    }));
  } else {
    let sum = 0, base = 0;
    sums = thin([...recs].sort((a, b) => a.exitTime - b.exitTime).map((r) => ({ t: r.exitTime, s: (sum += r.retPct), r: (base += r.basePct) })));
  }

  const years1 = from != null && to != null ? (mode === 'universe' ? papers.reduce((a, p) => a + p.eligible.filter(Boolean).length, 0) / 252 : (to - from) / (365.25 * 86400)) : 0;
  return {
    v: TEST_VERSION,
    mode, timeframe: o.timeframe, market: o.market ?? null, symbol: mode === 'symbol' ? o.symbol ?? papers[0]?.symbol ?? null : null,
    papers: new Set(papers.map((p) => p.symbol)).size, candles, from, to, n,
    winRate: n ? wins.length / n : null, meanPct: realMean, medianPct: median(rets), payoff: avgW != null && avgL != null && avgL < 0 ? avgW / -avgL : null, profitFactor: sumL > 0 ? sumW / sumL : null,
    avgBars: mean(recs.map((r) => r.bars)), perPaperYear: years1 > 0 ? n / years1 : null, openAtEnd: recs.filter((r) => r.reason === 'em aberto').length,
    totalReturnPct: single?.totalReturnPct ?? null, buyHoldPct: single?.buyHoldPct ?? null, maxDrawdownPct: single?.maxDrawdownPct ?? null, exposurePct: single?.exposurePct ?? null,
    ruler: { meanPct: mean(recs.map((r) => r.basePct)), edgePct: edgeMean, ciLow: ci?.low ?? null, ciHigh: ci?.high ?? null, notAbove: ci?.notAbove ?? null },
    bova: bova ? { trades: bovaRecs.length, edgePct: bovaEdge, holdPct: bovaHold, from: inRange[0]?.time ?? null } : null,
    cdi,
    placebo: { runs: pl.length, meanPct: plMean, beats },
    halves: { firstEdgePct: firstEdge, secondEdgePct: secondEdge, withoutBestYearEdgePct: withoutBest, bestYear },
    years, byPaper: [...group((r) => r.symbol)].map(([symbol, g]) => ({ symbol, n: g.length })).sort((a, b) => b.n - a.n || a.symbol.localeCompare(b.symbol)),
    minTrades, criteria, verdict,
    trades: recs.slice(-MAX_TRADES_SHOWN).map(({ month: _m, year: _y, basePct: _b, cdi: _c, ...t }) => t),
    series, sums,
  };
}

// ---------------------------------------------------------------------------------------------------- universo

export type UniverseRow = HistRow & { financial: number };

/** Ação ou unit da B3. IBOV11 é a liquidação das opções do Ibovespa: tem código de unit, mas é o índice. */
export const isStock = (symbol: string) => /^[A-Z0-9]{4}(3|4|5|6|11)$/.test(symbol) && symbol !== 'IBOV11';

/**
 * Trechos sem buraco: um papel que some do lote padrão por semanas (recuperação judicial, por exemplo) volta como se fosse
 * outro. Sem isso, uma posição atravessaria anos e o preço da volta contaria como ganho.
 */
function stretches(rows: UniverseRow[]): UniverseRow[][] {
  const out: UniverseRow[][] = [];
  rows.forEach((r, i) => { if (!i || r.time - rows[i - 1].time > UNIVERSE.maxGapDays * 86400) out.push([]); out[out.length - 1].push(r); });
  return out;
}

/**
 * Papéis do universo de teste: ações com 252 pregões ou mais, elegíveis em cada dia só se estiverem entre os 50 de maior
 * volume financeiro médio de 20 dias daquele dia (a lista é a do dia, não a de hoje). `bySymbol`: linhas em ordem de data.
 */
export function buildUniverse(bySymbol: Map<string, UniverseRow[]>, min = UNIVERSE.minCandles, top = UNIVERSE.top): Paper[] {
  type Item = { p: Paper; avg: number[] };
  const items: Item[] = [];
  for (const [symbol, all] of bySymbol) for (const rows of stretches(all)) {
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

/**
 * Só os candles que um teste guardado viu, de `from` a `to`, para refazer o gráfico dele. A base cresce para trás: um papel que já existia
 * antes de `from` tinha de esperar 252 pregões para entrar na lista, e a espera vale aqui também.
 */
export function cutPaper(p: Paper, from: number, to: number, min = 1): Paper {
  const a = p.candles.findIndex((x) => x.time >= from), candles = a < 0 ? [] : p.candles.slice(a).filter((x) => x.time <= to);
  return { ...p, candles, eligible: candles.map((_, i) => p.eligible[a + i] && i >= min - 1) };
}
