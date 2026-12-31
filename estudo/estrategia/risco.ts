/**
 * Estudo de risco: filtro de mercado, tamanho da posição e carteira mensal (risco.md, escrito antes de rodar).
 *
 * Uso: cd web && npx tsx ../estudo/estrategia/risco.ts <confere | filtro | tamanho | mensal | sorteio | info | stop> <pasta> [opções]
 * `stop`: a prova de stop-no-fechamento.md; opção: o período (0: 2001–2012, 1: 2013–2020, 2: 2021–2026).
 * Pasta: base.csv (dados.ts, de 2000 a 2026), mercado.csv (para as condições que olham o mercado), ibov.csv (AAAA-MM-DD, abertura, máxima, mínima, fechamento), cdi.csv.
 *
 * O que risco.md deixa em aberto, decidido aqui antes de rodar:
 * - a carteira corre de 2001 a 2026 sem parar, e cada período é um trecho dela (retorno e queda contados do fechamento anterior ao trecho);
 * - "na média das doze" é a média simples das doze carteiras; a queda se compara pela razão entre as médias;
 * - filtros deslocados: 500 deslocamentos igualmente espaçados, de 250 pregões em diante;
 * - a carteira encolhida do teste de tamanho iguala a exposição média do trecho que está sendo comparado;
 * - carteiras sorteadas contra a regra: as duas sem custo, como em ../forca, porque o sorteio troca de papel muito mais;
 * - sem pregão do Ibovespa na fonte (4 dias), vale o estado do último que houve.
 */
import { entryLevels } from '../../web/src/lib/backtest';
import { above, atLeast } from '../../web/src/lib/indicators';
import { brDayNo, strategyPlan, type StrategyPlan } from '../../web/src/lib/strategy';
import { buildUniverse, paperTrades, rng, TEST_COST_PCT, type Paper } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';
import { cdiRates, cdiValue, csv, f, mean, monthNo, row } from './contas';
import { readBova, readRows } from './dados';
import { TWELVE } from './doze';

const [what, dir, ...opts] = process.argv.slice(2), COST = TEST_COST_PCT / 100;
const SPLIT = ['2000-12-31', '2012-12-31', '2020-12-31', '2026-12-31'], NAMES = ['2001–2012', '2013–2020', '2021–2026', '26 anos'];
const SLOTS = 10, WEIGHT = 0.1, RISK = 0.005;

// ---------------------------------------------------------------------------------------------------- dados

export type World = {
  papers: Paper[]; days: number[]; dates: string[];
  /** De cada papel: o pregão (índice em `days`) de cada candle e o volume médio de 20 dias. */
  at: Int32Array[]; vol: Float64Array[];
  /** Quanto 1 real no CDI vale na manhã de cada pregão. */
  cdi: Float64Array; market: Candle[]; ibov: Float64Array; /** Ibovespa acima da média de 200 no fechamento. */ up: Uint8Array;
  /** Primeiro e último índice de cada período (o primeiro é o fechamento anterior) e dos 26 anos. */
  spans: [number, number][];
  /** Só para informar: a parte do preço da véspera que cada pregão pagou em dividendos (estimada). Vazio: não se sabe. */
  paid: (Float64Array | null)[];
};

export function load(papers: Paper[], financial: (p: Paper) => number[]): World {
  const days = [...new Set(papers.flatMap((p) => p.candles.map((c) => brDayNo(c.time))))].sort((a, b) => a - b), index = new Map(days.map((d, i) => [d, i])), dates = days.map((d) => new Date(d * 864e5).toISOString().slice(0, 10));
  const value = cdiValue(cdiRates(dir)), ib = csv(`${dir}/ibov.csv`).map((x): [string, number] => [x[0], +x[4]]);
  const ibov = new Float64Array(days.length), up = new Uint8Array(days.length);
  let j = 0, sum = 0, state = 0;
  dates.forEach((d, i) => {
    for (; j < ib.length && ib[j][0] <= d; j++) { sum += ib[j][1] - (j >= 200 ? ib[j - 200][1] : 0); if (j >= 199) state = above(ib[j][1], sum / 200) ? 1 : 0; }
    ibov[i] = ib[j - 1][1]; up[i] = state;
  });
  const last = (d: string) => dates.findLastIndex((x) => x <= d), edge = SPLIT.map(last);
  return {
    papers, days, dates, at: papers.map((p) => Int32Array.from(p.candles, (c) => index.get(brDayNo(c.time))!)),
    vol: papers.map((p) => { const x = financial(p); let s = 0; return Float64Array.from(x, (v, i) => { s += v - (i >= 20 ? x[i - 20] : 0); return s / 20; }); }),
    cdi: Float64Array.from(dates, value), market: readBova(`${dir}/mercado.csv`), ibov, up, spans: [[edge[0], edge[1]], [edge[1], edge[2]], [edge[2], edge[3]], [edge[0], edge[3]]], paid: papers.map(() => null),
  };
}
function real(): World {
  const rows = readRows(`${dir}/base.csv`), papers = buildUniverse(rows), of = (p: Paper) => { const all = rows.get(p.symbol)!, a = all.findIndex((r) => r.time === p.candles[0].time); return all.slice(a, a + p.candles.length); };
  const w = load(papers, (p) => of(p).map((r) => r.financial));
  // dividendo estimado: a B3 mudou o número de distribuição sem haver ajuste no preço, e a abertura ficou abaixo da noite mediana da lista
  const nights: number[][] = w.days.map(() => []), night = (p: Paper, i: number) => p.candles[i].open / p.candles[i - 1].close;
  papers.forEach((p, k) => { for (let i = 1; i < p.candles.length; i++) if (p.eligible[i - 1]) nights[w.at[k][i]].push(night(p, i)); });
  const middle = nights.map((x) => (x.length ? x.sort((a, b) => a - b)[x.length >> 1] : 1));
  w.paid = papers.map((p, k) => { const r = of(p); return Float64Array.from(r, (x, i) => (i && x.dismes !== r[i - 1].dismes && Math.abs(night(p, i) / (x.open / r[i - 1].close) - 1) < 1e-9 ? 1 - night(p, i) / middle[w.at[k][i]] : 0)); });
  return w;
}

// ---------------------------------------------------------------------------------------------------- a carteira

type Book = { plans: StrategyPlan[]; /** Sinais de cada pregão, dos mais negociados aos menos: papel e candle. */ signals: [number, number][][] };
export function bookOf(w: World, def: (typeof TWELVE)[number]['def']): Book {
  const plans = w.papers.map((p) => strategyPlan(p.candles, def, w.market)), signals: Book['signals'] = w.days.map(() => []);
  w.papers.forEach((p, k) => plans[k].signal.forEach((s, i) => { if (s && p.eligible[i] && i < p.candles.length - 1) signals[w.at[k][i]].push([k, i]); }));
  for (const s of signals) s.sort((a, b) => w.vol[b[0]][b[1]] - w.vol[a[0]][a[1]]);
  return { plans, signals };
}

type Pos = { k: number; i: number; entry: number; price: number; paid: number; qty: number; stop: number | null; target: number | null; leave: string | null };
type Rule = { slots?: number; allow?: Uint8Array | null; /** Parte do patrimônio, conhecendo o preço de compra e o stop. */ size?: (price: number, stop: number | null) => number; /** Com caixa infinito, só para conferir as operações. */ free?: boolean; /** Soma ao caixa os dividendos estimados. */ dividends?: boolean; /** Tocou no stop: vende no fechamento do dia (stop-no-fechamento.md). */ late?: boolean; trades?: { symbol: string; entry: number; exit: number; ret: number; reason: string }[] };
export type Curve = { equity: Float64Array; exposure: Float64Array; n: number };

/** Dia a dia: vende na abertura, compra na abertura, stop e alvo dentro do pregão, sinais e avaliação no fechamento. O caixa rende CDI. */
export function portfolio(w: World, b: Book, r: Rule = {}): Curve {
  const n = w.days.length, equity = new Float64Array(n), exposure = new Float64Array(n), slots = r.slots ?? SLOTS, size = r.size ?? (() => WEIGHT);
  const buys: [number, number][][] = Array.from({ length: n }, () => []), held = new Uint8Array(w.papers.length);
  let cash = 100, open: Pos[] = [], count = 0;
  const sell = (p: Pos, i: number, price: number, reason: string) => {
    cash += p.qty * price - COST * p.paid; held[p.k] = 0; p.qty = 0; count++;
    r.trades?.push({ symbol: w.papers[p.k].symbol, entry: w.papers[p.k].candles[p.entry].time, exit: w.papers[p.k].candles[i].time, ret: (price / p.price - 1 - COST) * 100, reason });
  };
  for (let d = 0; d < n; d++) {
    if (d) cash *= w.cdi[d] / w.cdi[d - 1];
    const base = d ? equity[d - 1] : cash, today = (p: Pos) => p.i + 1 < w.at[p.k].length && w.at[p.k][p.i + 1] === d;
    let closed = false;
    for (const p of open) if (p.leave && today(p)) { if (r.dividends) cash += p.qty * w.papers[p.k].candles[p.i].close * w.paid[p.k]![p.i + 1]; sell(p, p.i + 1, w.papers[p.k].candles[p.i + 1].open, p.leave); closed = true; }
    if (closed) open = open.filter((p) => p.qty > 0);
    if (buys[d].length > 1) buys[d].sort((x, y) => w.vol[y[0]][y[1]] - w.vol[x[0]][x[1]]);
    for (const [k, i] of buys[d]) {
      const price = w.papers[k].candles[i + 1].open, lv = entryLevels(b.plans[k], i + 1, price);
      held[k] = 0; // a ordem saiu; volta a valer se comprar
      if (!lv || open.length >= slots) continue;
      const paid = r.free ? 1 : Math.min(size(price, lv.stop) * base, cash);
      if (paid <= 1e-9) continue;
      cash -= paid; held[k] = 1;
      open.push({ k, i, entry: i + 1, price, paid, qty: paid / price, ...lv, leave: null });
    }
    closed = false;
    for (const p of open) {
      if (!today(p)) continue;
      if (r.dividends && p.i >= p.entry) cash += p.qty * w.papers[p.k].candles[p.i].close * w.paid[p.k]![p.i + 1];
      const i = ++p.i, c = w.papers[p.k].candles[i], plan = b.plans[p.k], target = p.target ?? plan.targetAt(i);
      if (p.stop !== null && atLeast(p.stop, c.low)) sell(p, i, r.late ? c.close : Math.min(c.open, p.stop), 'stop');
      else if (target !== null && above(c.high, target)) sell(p, i, Math.max(c.open, target), 'alvo');
      else if (i === w.papers[p.k].candles.length - 1) sell(p, i, c.close, 'em aberto');
      else p.leave = plan.sell[i] ? 'sinal contrário' : plan.maxBars !== null && i - p.entry + 1 >= plan.maxBars ? 'tempo' : null;
      closed ||= p.qty === 0;
    }
    if (closed) open = open.filter((p) => p.qty > 0);
    if (!r.allow || r.allow[d]) for (const s of b.signals[d]) if (!held[s[0]]) { held[s[0]] = 1; buys[w.at[s[0]][s[1] + 1]].push(s); }
    let value = 0;
    for (const p of open) value += p.qty * w.papers[p.k].candles[p.i].close;
    equity[d] = cash + value; exposure[d] = value / equity[d];
  }
  return { equity, exposure, n: count };
}

type Stat = { year: number; fall: number; ratio: number; exposure: number };
export function stat(w: World, e: ArrayLike<number>, [a, z]: [number, number], exposure?: ArrayLike<number>): Stat {
  let peak = e[a], fall = 0, x = 0;
  for (let i = a + 1; i <= z; i++) { peak = Math.max(peak, e[i]); fall = Math.max(fall, 1 - e[i] / peak); x += exposure?.[i] ?? 0; }
  const year = (Math.pow(e[z] / e[a], 365.25 / (w.days[z] - w.days[a])) - 1) * 100;
  return { year, fall: fall * 100, ratio: year / (fall * 100), exposure: (x / (z - a)) * 100 };
}
const avg = (s: Stat[], k: keyof Stat) => mean(s.map((x) => x[k]));
const riskSize = (price: number, stop: number | null) => (stop === null ? WEIGHT : Math.min(WEIGHT, RISK / (1 - stop / price)));
const pct = (x: number, d = 1) => f(x, d).replace('+', '');

// ---------------------------------------------------------------------------------------------------- conferência: as operações do app
if (what === 'confere') {
  const w = real();
  console.log(`Ibovespa acima da média de 200: ${w.spans.map(([a, z], k) => { const s = w.up.slice(a + 1, z + 1); let t = 0; for (let i = 1; i < s.length; i++) t += s[i] !== s[i - 1] ? 1 : 0; return `${NAMES[k]} ${Math.round((s.reduce((x, y) => x + y, 0) / s.length) * 100)}% dos pregões, ${t} trocas`; }).join('; ')}`);
  for (const s of TWELVE) {
    const trades: NonNullable<Rule['trades']> = [];
    portfolio(w, bookOf(w, s.def), { slots: Infinity, free: true, trades });
    const mine = new Map(trades.map((t) => [`${t.symbol}|${t.entry}`, t])), app = w.papers.flatMap((p) => paperTrades(p.candles, s.def, p.eligible, w.market).trades.map((t) => ({ ...t, symbol: p.symbol })));
    const same = app.filter((t) => { const m = mine.get(`${t.symbol}|${t.entryTime}`); return m && m.exit === t.exitTime && m.reason === t.reason && Math.abs(m.ret - t.retPct) < 1e-9; }).length;
    row(s.key, app.length, trades.length, same, same === app.length && same === trades.length ? 'iguais' : 'DIFERENTES');
  }
}

// ---------------------------------------------------------------------------------------------------- 1 e 2, e as duas juntas
if (what === 'filtro' || what === 'tamanho') {
  const w = real(), P = [0, 1, 2, 3], stats = (c: Curve) => P.map((k) => stat(w, c.equity, w.spans[k], c.exposure));
  type Side = { s: Stat[][]; n: number[] }; // [estratégia][trecho]
  const side = (): Side => ({ s: [], n: [] }), put = (x: Side, c: Curve) => { x.s.push(stats(c)); x.n.push(c.n); };
  const col = (x: Side, k: number) => x.s.map((r) => r[k]), m = (x: Side, k: number, v: keyof Stat) => avg(col(x, k), v);
  const table = (label: string, a: Side, b: Side) => {
    console.log(`\n${label}\n${'trecho'.padEnd(12)}| retorno ao ano | queda máxima | exposição | retorno ÷ queda`);
    for (const k of P) console.log(`${NAMES[k].padEnd(12)}| ${pct(m(a, k, 'year'))} -> ${pct(m(b, k, 'year'))} (${f(m(b, k, 'year') - m(a, k, 'year'))}) | ${pct(m(a, k, 'fall'))} -> ${pct(m(b, k, 'fall'))} (razão ${pct(m(b, k, 'fall') / m(a, k, 'fall'), 2)}) | ${pct(m(a, k, 'exposure'), 0)}% -> ${pct(m(b, k, 'exposure'), 0)}% | ${pct(m(a, k, 'ratio'), 3)} -> ${pct(m(b, k, 'ratio'), 3)}`);
  };
  const each = (a: Side, b: Side) => TWELVE.forEach((s, i) => { const x = a.s[i][3], y = b.s[i][3]; row(s.key, a.n[i], b.n[i], `| ${pct(x.year)} -> ${pct(y.year)}`, `| ${pct(x.fall)} -> ${pct(y.fall)}`, `| ${pct(x.ratio, 2)} -> ${pct(y.ratio, 2)}`, `| ${pct(x.exposure, 0)}% -> ${pct(y.exposure, 0)}%`); });
  console.log(`CDI ao ano: ${w.spans.map((s) => pct(stat(w, w.cdi, s).year)).join(' / ')} | Ibovespa: ${w.spans.map((s) => stat(w, w.ibov, s)).map((x) => `${pct(x.year)} (queda ${pct(x.fall)})`).join(' / ')}`);

  if (what === 'filtro') {
    const off = side(), on = side(), [a, z] = w.spans[3], len = z - a + 1, seq = w.up.slice(a, z + 1), many = +(opts[0] ?? 500);
    const shifts = Array.from({ length: many }, (_, i) => { const by = 250 + Math.floor((i * (len - 500)) / many), allow = new Uint8Array(w.days.length); for (let j = 0; j < len; j++) allow[a + j] = seq[(j + by) % len]; return allow; });
    const fake: Stat[][] = shifts.map(() => []);
    for (const s of TWELVE) {
      const b = bookOf(w, s.def); put(off, portfolio(w, b)); put(on, portfolio(w, b, { allow: w.up }));
      shifts.forEach((allow, i) => { const c = portfolio(w, b, { allow }); fake[i].push(stat(w, c.equity, w.spans[3])); });
    }
    table('FILTRO: sem -> com, na média das doze', off, on); each(off, on);
    const mine = m(on, 3, 'ratio'), beats = fake.filter((x) => avg(x, 'ratio') < mine).length / many;
    console.log(`\n${many} filtros deslocados: retorno ÷ queda médio ${pct(mean(fake.map((x) => avg(x, 'ratio'))), 3)} (queda ${pct(mean(fake.map((x) => avg(x, 'fall'))))}, retorno ${pct(mean(fake.map((x) => avg(x, 'year'))))}); o de verdade, ${pct(mine, 3)}, é maior que ${pct(beats * 100)}% deles`);
    const better = TWELVE.filter((_, i) => on.s[i][3].ratio > off.s[i][3].ratio).length;
    console.log(`1. queda em 3/4 ou menos: ${[0, 1, 2].map((k) => m(on, k, 'fall') <= 0.75 * m(off, k, 'fall')).join(', ')} | 2. retorno não piora 0,5: ${[0, 1, 2].map((k) => m(on, k, 'year') >= m(off, k, 'year') - 0.5).join(', ')} | 3. acima de 95% dos deslocados: ${beats >= 0.95} | 4. melhora em ${better} de 12: ${better >= 9}`);
  } else {
    const start = side(), risk = side(), both = side(), fixed = side(), rich = side();
    for (const s of TWELVE) {
      const b = bookOf(w, s.def), c = portfolio(w, b, { size: riskSize });
      put(start, portfolio(w, b)); put(risk, c); put(both, portfolio(w, b, { size: riskSize, allow: w.up })); put(rich, portfolio(w, b, { size: riskSize, dividends: true }));
      // a carteira de tamanho fixo com a mesma exposição média, em cada trecho
      const want = stats(c), n: number[] = [];
      fixed.s.push(P.map((k) => {
        let g = WEIGHT * 0.7, x = want[k];
        for (let t = 0; t < 10; t++) { const y = portfolio(w, b, { size: () => g }); x = stats(y)[k]; n[k] = y.n; if (Math.abs(x.exposure - want[k].exposure) < 0.005) break; g *= want[k].exposure / x.exposure; }
        if (Math.abs(x.exposure - want[k].exposure) > 0.05) console.log('  não igualou a exposição', s.key, NAMES[k], x.exposure, want[k].exposure);
        return x;
      })); fixed.n.push(n[3]);
    }
    table('TAMANHO: fixo com a mesma exposição -> risco igual, na média das doze', fixed, risk); each(fixed, risk);
    const better = TWELVE.filter((_, i) => risk.s[i][3].fall < fixed.s[i][3].fall - 0.05).length; // stop fixo de 4% cai no teto de 10%: as duas carteiras são a mesma
    console.log(`1. queda menor: ${[0, 1, 2].map((k) => m(risk, k, 'fall') < m(fixed, k, 'fall')).join(', ')} | 2. retorno não piora 0,25: ${[0, 1, 2].map((k) => m(risk, k, 'year') >= m(fixed, k, 'year') - 0.25).join(', ')} | 3. queda menor em ${better} de 12: ${better >= 9}`);
    table('INFORMAÇÃO: 10% em cada, sem filtro -> risco igual e filtro, juntos', start, both);
    table('INFORMAÇÃO: risco igual, sem -> com os dividendos estimados', risk, rich);
    console.log('\nINFORMAÇÃO: risco igual, cada estratégia, retorno ao ano (queda)'); TWELVE.forEach((s, i) => row(s.key, ...P.map((k) => `${pct(risk.s[i][k].year)} (${pct(risk.s[i][k].fall)})`.padStart(13))));
  }
}

// ---------------------------------------------------------------------------------------------------- 3. carteira mensal
const SIDE = 0.001, PICK = 10;
/** Último candle do papel no pregão `d` ou antes dele (-1: ainda não negociava). */
function until(at: Int32Array, d: number) { let a = 0, b = at.length; while (a < b) { const m = (a + b) >> 1; if (at[m] <= d) a = m + 1; else b = m; } return a - 1; }
type Item = { k: number; score: number; /** Da abertura da troca à da troca seguinte. */ ret: number };
export function monthly(w: World) {
  const ends: number[] = []; w.dates.forEach((d, i) => { if (i + 1 < w.dates.length && d.slice(0, 7) !== w.dates[i + 1].slice(0, 7)) ends.push(i); });
  const list = ends.map((d, t): Item[] => {
    if (t < 12) return [];
    return w.papers.flatMap((p, k) => {
      const i = until(w.at[k], d); if (i < 0 || w.at[k][i] !== d || !p.eligible[i]) return [];
      const [a, b] = [ends[t - 12], ends[t - 1]].map((x) => { const j = until(w.at[k], x); return j >= 0 && w.days[x] - brDayNo(p.candles[j].time) <= 10 ? p.candles[j].close : null; });
      if (a === null || b === null) return [];
      const j = i + 1 < p.candles.length && w.at[k][i + 1] === d + 1 ? p.candles[i + 1].open : p.candles[i].close, z = t + 1 < ends.length ? ends[t + 1] + 1 : w.days.length - 1, e = until(w.at[k], z);
      return [{ k, score: b / a - 1, ret: (t + 1 < ends.length && w.at[k][e] === z ? p.candles[e].open : p.candles[e].close) / j - 1 }];
    });
  });
  /** Partes iguais do que `pick` escolher, trocando na abertura do pregão seguinte. `allow`: se não, tudo no CDI até o mês seguinte. */
  const run = (pick: (x: Item[]) => Item[], allow: Uint8Array | null, side = SIDE, dividends = false): Float64Array => {
    const equity = new Float64Array(w.days.length).fill(100); let cash = 100, held = new Map<number, number>(), t = 0;
    const px = (k: number, d: number, open: boolean) => { const i = until(w.at[k], d), c = w.papers[k].candles[i]; return open && w.at[k][i] === d ? c.open : c.close; };
    for (let d = 1; d < w.days.length; d++) {
      cash *= w.cdi[d] / w.cdi[d - 1];
      if (dividends) for (const [k, q] of held) { const i = until(w.at[k], d); if (i && w.at[k][i] === d) cash += q * w.papers[k].candles[i - 1].close * w.paid[k]![i]; }
      while (t < ends.length && ends[t] < d - 1) t++;
      if (ends[t] === d - 1 && list[t].length >= PICK) {
        const value = new Map([...held].map(([k, q]) => [k, q * px(k, d, true)])), total = cash + [...value.values()].reduce((x, y) => x + y, 0), chosen = !allow || allow[d - 1] ? pick(list[t]) : [];
        let traded = 0; const now = new Map<number, number>();
        for (const x of chosen) { const v = total / chosen.length; traded += Math.abs(v - (value.get(x.k) ?? 0)); now.set(x.k, v); }
        for (const [k, v] of value) if (!now.has(k)) traded += v;
        const left = 1 - (side * traded) / total; // o custo sai de todos por igual
        held = new Map([...now].map(([k, v]) => [k, (v * left) / px(k, d, true)])); cash = chosen.length ? 0 : total * left;
      }
      let v = cash; for (const [k, q] of held) v += q * px(k, d, false); equity[d] = v;
    }
    return equity;
  };
  return { ends, list, run };
}
const strongest = (x: Item[]) => [...x].sort((a, b) => b.score - a.score).slice(0, PICK);

if (what === 'mensal') {
  const w = real(), m = monthly(w), top = m.run(strongest, w.up), all = m.run((x) => x, w.up), curves: [string, ArrayLike<number>][] = [['fortes com filtro', top], ['50 com filtro', all], ['fortes sem filtro', m.run(strongest, null)], ['50 sem filtro', m.run((x) => x, null)], ['Ibovespa', w.ibov], ['CDI', w.cdi], ['fortes, filtro e div.', m.run(strongest, w.up, SIDE, true)], ['50, filtro e div.', m.run((x) => x, w.up, SIDE, true)], ['50 com dividendos', m.run((x) => x, null, SIDE, true)]];
  console.log('retorno ao ano (queda máxima)'); row('', ...NAMES.map((n) => n.padStart(15)));
  for (const [n, e] of curves) row(n, ...w.spans.map((s) => { const x = stat(w, e, s); return `${pct(x.year)} (${pct(x.fall)})`.padStart(15); }));
  const S = (e: ArrayLike<number>, k: number) => stat(w, e, w.spans[k]);
  // sem o melhor ano (o de maior vantagem sobre o CDI)
  const without = [0, 1, 2].map((k) => {
    const [a, z] = w.spans[k], years = [...new Set(w.dates.slice(a + 1, z + 1).map((d) => d.slice(0, 4)))], part = years.map((y) => { const i = w.dates.findLastIndex((d) => d < y), j = w.dates.findLastIndex((d) => d <= `${y}-12-31`); return { y, r: top[j] / top[i], c: w.cdi[j] / w.cdi[i], n: w.days[j] - w.days[i] }; });
    const best = part.reduce((x, y) => (y.r / y.c > x.r / x.c ? y : x)), rest = part.filter((x) => x !== best), n = rest.reduce((x, y) => x + y.n, 0), year = (g: number[]) => (Math.pow(g.reduce((x, y) => x * y, 1), 365.25 / n) - 1) * 100;
    return { best: best.y, r: year(rest.map((x) => x.r)), c: year(rest.map((x) => x.c)) };
  });
  // 1.000 carteiras sorteadas, sem custo, contra a regra sem custo, mês a mês
  const rand = rng(20261231), months = m.ends.map((d, t) => ({ d, list: m.list[t], on: w.up[d] === 1 })).filter((x) => x.list.length >= PICK);
  const idle = months.map((x, i) => w.cdi[i + 1 < months.length ? months[i + 1].d + 1 : w.days.length - 1] / w.cdi[x.d + 1]), total = (pick: (x: Item[]) => Item[]) => months.reduce((g, x, i) => g * (x.on ? 1 + mean(pick(x.list).map((y) => y.ret)) : idle[i]), 1);
  const mine = total(strongest), some = (x: Item[]) => { const u = [...x]; for (let k = 0; k < PICK; k++) { const j = k + Math.floor(rand() * (u.length - k)); [u[k], u[j]] = [u[j], u[k]]; } return u.slice(0, PICK); };
  let below = 0; for (let i = 0; i < 1000; i++) if (total(some) < mine) below++;
  const ok = (g: (k: number) => boolean) => [0, 1, 2].map((k) => (g(k) ? 'sim' : 'NÃO')).join(', ');
  console.log(`1. mais que o CDI: ${ok((k) => S(top, k).year > S(w.cdi, k).year)}\n2. mais que o Ibovespa: ${ok((k) => S(top, k).year > S(w.ibov, k).year)}\n3. mais que as 50 com filtro: ${ok((k) => S(top, k).year > S(all, k).year)}\n4. queda menor que a do Ibovespa: ${ok((k) => S(top, k).fall < S(w.ibov, k).fall)}`);
  console.log(`5. sem o melhor ano, acima do CDI: ${ok((k) => without[k].r > without[k].c)} (${without.map((x) => `sem ${x.best} ${pct(x.r)} contra ${pct(x.c)}`).join('; ')})\n6. maior que ${pct(below / 10)}% de 1.000 sorteadas`);
}

// ---------------------------------------------------------------------------------------------------- conferência: preços sorteados
if (what === 'sorteio') {
  const rand = rng(+(opts[0] ?? 1)), gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()), weekdays = Array.from({ length: 9490 }, (_, i) => Date.UTC(2000, 0, 3, 3) / 1000 + i * 86400).filter((t) => ![0, 6].includes(new Date(t * 1000).getUTCDay()));
  const gain = Array.from({ length: +(opts[1] ?? 20) }, () => {
    const rows = new Map(Array.from({ length: 120 }, (_, k) => { let p = 100; const size = Math.exp(gauss()), symbol = `F${k}`; return [symbol, weekdays.map((time) => { const open = p; p *= Math.exp(0.022 * gauss()); return { symbol, time, open, high: Math.max(open, p), low: Math.min(open, p), close: p, volume: 1, financial: size * Math.exp(0.3 * gauss()), dismes: 100, event: null }; })]; }));
    const w = load(buildUniverse(rows), (p) => rows.get(p.symbol)!.map((r) => r.financial)), m = monthly(w), s = w.spans[3];
    return stat(w, m.run(strongest, null, 0), s).year - stat(w, m.run((x) => x, null, 0), s).year;
  });
  console.log(`mais fortes menos as 50 iguais, sem custo, em ${gain.length} mercados sorteados: ${f(mean(gain))} ponto ao ano (de ${f(Math.min(...gain))} a ${f(Math.max(...gain))})`);
}

// ---------------------------------------------------------------------------------------------------- informação: por operação, com o mercado acima e abaixo da média
if (what === 'info') {
  const w = real();
  row('', ...NAMES.slice(0, 3).flatMap((n) => [n, 'acima', 'abaixo']));
  for (const s of TWELVE) {
    const out: string[] = [], ops = w.papers.flatMap((p, k) => paperTrades(p.candles, s.def, p.eligible, w.market).trades.map((t) => { const a = w.at[k][t.entryIdx], z = w.at[k][t.exitIdx]; return { a, up: w.up[w.at[k][t.entryIdx - 1]], v: t.retPct - (w.cdi[z] / w.cdi[a] - 1) * 100 }; }));
    for (const [a, z] of w.spans.slice(0, 3)) { const x = ops.filter((o) => o.a > a && o.a <= z); out.push(String(x.length), f(mean(x.filter((o) => o.up).map((o) => o.v))), f(mean(x.filter((o) => !o.up).map((o) => o.v)))); }
    row(s.key, ...out);
  }
}

// ---------------------------------------------------------------------------------------------------- stop-no-fechamento.md
if (what === 'stop') {
  const w = real(), k = +(opts[0] ?? 0), [a, z] = w.spans[k], months = new Map<number, Float64Array>(), T = TWELVE.length;
  const falls: [number, number][] = [], worst: [number, number][] = [], gains: number[] = [], tail = (x: number[]) => mean([...x].sort((p, q) => p - q).slice(0, Math.max(1, Math.round(x.length / 100))));
  console.log(`${NAMES[k]}: ${''.padEnd(9)} operações | no stop | média: no toque -> no fechamento (melhora) | 1% piores | queda máxima da carteira | retorno ao ano`);
  TWELVE.forEach((s, n) => {
    const ops = w.papers.flatMap((p, i) => paperTrades(p.candles, s.def, p.eligible, w.market).trades.filter((t) => w.at[i][t.entryIdx] > a && w.at[i][t.entryIdx] <= z).map((t) => ({ t, late: t.reason === 'stop' ? (p.candles[t.exitIdx].close / t.entryPrice - 1 - COST) * 100 : t.retPct })));
    for (const { t, late } of ops) { const m = monthNo(t.entryTime), g = months.get(m) ?? months.set(m, new Float64Array(T * 2)).get(m)!; g[n * 2] += late - t.retPct; g[n * 2 + 1]++; }
    const now = ops.map((o) => o.t.retPct), late = ops.map((o) => o.late), b = bookOf(w, s.def), [x, y] = [portfolio(w, b), portfolio(w, b, { late: true })].map((c) => stat(w, c.equity, w.spans[k]));
    gains.push(mean(late) - mean(now)); worst.push([tail(now), tail(late)]); falls.push([x.fall, y.fall]);
    row(s.key, ops.length, `${Math.round((ops.filter((o) => o.t.reason === 'stop').length / ops.length) * 100)}%`, `| ${f(mean(now), 3)} -> ${f(mean(late), 3)} (${f(gains[n], 3)})`, `| ${f(tail(now), 1)} -> ${f(tail(late), 1)}`, `| ${pct(x.fall)} -> ${pct(y.fall)}`, `| ${pct(x.year)} -> ${pct(y.year)}`);
  });
  const m = [...months.values()], rand = rng(20261229), out: number[] = [];
  for (let d = 0; d < 5000; d++) { const sum = new Float64Array(T * 2); for (let i = 0; i < m.length; i++) { const x = m[Math.floor(rand() * m.length)]; for (let j = 0; j < sum.length; j++) sum[j] += x[j]; } out.push(mean(TWELVE.map((_, n) => sum[n * 2] / sum[n * 2 + 1]))); }
  out.sort((p, q) => p - q);
  const col = (x: [number, number][], i: number) => mean(x.map((y) => y[i])), up = gains.filter((x) => x > 0).length;
  console.log(`1. melhora média ${f(mean(gains), 3)}: ${mean(gains) >= 0.05} | 2. 99%: ${f(out[25], 3)} a ${f(out[4974], 3)}: ${out[25] > 0} | 3. positiva em ${up} de ${T}: ${up >= 9}`);
  console.log(`4. queda máxima ${pct(col(falls, 0))} -> ${pct(col(falls, 1))} (razão ${pct(col(falls, 1) / col(falls, 0), 3)}): ${col(falls, 1) <= 1.05 * col(falls, 0)} | 5. 1% piores ${f(col(worst, 0), 1)} -> ${f(col(worst, 1), 1)} (razão ${pct(col(worst, 1) / col(worst, 0), 3)}): ${col(worst, 1) / col(worst, 0) <= 1.25}`);
}
