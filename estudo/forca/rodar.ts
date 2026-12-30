/** Roda o estudo de criterios.md. Uso (na pasta web): npx tsx ../estudo/forca/rodar.ts ibov.json
 *  ibov.json: [["AAAA-MM-DD", fechamento], ...] desde 2012. Grava o resultado em web/src/lib/forca-resultado.json. */
import { readFileSync, writeFileSync } from 'node:fs';
import { readB3Zip } from '../../web/src/lib/cotahist-import';
import { parseScanLine, type ScanRow } from '../../web/src/lib/scan';

const FIRST = 2012, MIN = 252, TOP = 50, PICK = 10, SIDE = 0.001, SPLIT = '2021';

type Paper = { symbol: string; idx: Map<number, number>; days: number[]; open: number[]; close: number[]; avg: number[] };
type Month = { entry: string; exit: string; strategy: number; equal: number; strategyGross: number; universe: number[]; held: { symbol: string; ret: number }[] };

const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

function paper(symbol: string, time: number[], open: number[], close: number[], financial: number[]): Paper {
  let sum = 0;
  const avg = financial.map((f, i) => { sum += f - (i >= 20 ? financial[i - 20] : 0); return sum / 20; });
  return { symbol, days: time, idx: new Map(time.map((t, i) => [t, i])), open, close, avg };
}

async function load(): Promise<Paper[]> {
  const bySymbol = new Map<string, ScanRow[]>();
  for (let y = FIRST; y <= new Date().getUTCFullYear(); y++) {
    const found = await readB3Zip(`COTAHIST_A${y}.ZIP`, (line) => {
      const r = parseScanLine(line);
      if (!r || !/^[A-Z0-9]{4}(3|4|5|6|11)$/.test(r.symbol)) return;
      (bySymbol.get(r.symbol) ?? bySymbol.set(r.symbol, []).get(r.symbol)!).push(r);
    });
    console.error(y, found ? 'ok' : 'sem arquivo');
  }
  return [...bySymbol].filter(([, rows]) => rows.length >= MIN).map(([symbol, rows]) => {
    rows.sort((a, b) => a.time - b.time);
    const factor = new Array<number>(rows.length).fill(1);
    for (let i = rows.length - 1, f = 1; i >= 0; i--) {
      factor[i] = f;
      if (i > 0 && rows[i].dismes !== rows[i - 1].dismes) f *= rows[i].open / rows[i - 1].close;
    }
    return paper(symbol, rows.map((r) => r.time), rows.map((r, i) => r.open * factor[i]), rows.map((r, i) => r.close * factor[i]), rows.map((r) => r.financial));
  });
}

/** Último índice do papel em ou antes do dia (-1 se ainda não negociava). */
function at(p: Paper, day: number): number {
  const exact = p.idx.get(day);
  if (exact !== undefined) return exact;
  let lo = 0, hi = p.days.length - 1, hit = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (p.days[m] <= day) { hit = m; lo = m + 1; } else hi = m - 1; }
  return hit;
}

function simulate(papers: Paper[]): Month[] {
  const days = [...new Set(papers.flatMap((p) => p.days))].sort((a, b) => a - b);
  const ends = days.map((_, i) => i).filter((i) => i + 1 === days.length || iso(days[i]).slice(0, 7) !== iso(days[i + 1]).slice(0, 7));
  const out: Month[] = [];
  let prevS = new Map<string, number>(), prevE = new Map<string, number>();
  /** Troca a carteira: custo sobre o que muda; devolve o retorno líquido e os pesos ao fim do mês. */
  const step = (held: { symbol: string; ret: number }[], prev: Map<string, number>) => {
    const w = 1 / held.length, now = new Set(held.map((h) => h.symbol));
    let turnover = held.reduce((a, h) => a + Math.abs(w - (prev.get(h.symbol) ?? 0)), 0);
    for (const [s, v] of prev) if (!now.has(s)) turnover += v;
    const gross = mean(held.map((h) => h.ret));
    return { gross, net: (1 - SIDE * turnover) * (1 + gross) - 1, weights: new Map(held.map((h) => [h.symbol, (w * (1 + h.ret)) / (1 + gross)])) };
  };
  for (let t = 12; t < ends.length; t++) {
    const d = days[ends[t]];
    if (ends[t] + 1 >= days.length) break; // sem pregão seguinte para comprar
    const entry = days[ends[t] + 1];
    const exit = t + 1 < ends.length && ends[t + 1] + 1 < days.length ? days[ends[t + 1] + 1] : null; // null = até o último fechamento
    const universe = papers.flatMap((p) => { const i = p.idx.get(d); return i !== undefined && i >= MIN - 1 ? [{ p, i }] : []; })
      .sort((a, b) => b.p.avg[b.i] - a.p.avg[a.i]).slice(0, TOP);
    const scored = universe.flatMap(({ p, i }) => {
      const a = at(p, days[ends[t - 12]]), b = at(p, days[ends[t - 1]]);
      // precisa ter negociado perto das duas datas
      if (a < 0 || b < 0 || days[ends[t - 12]] - p.days[a] > 10 * 86400 || days[ends[t - 1]] - p.days[b] > 10 * 86400) return [];
      const j = p.idx.get(entry);
      const buy = j !== undefined ? p.open[j] : p.close[i];
      let sell: number;
      if (exit === null) sell = p.close[p.close.length - 1];
      else { const k = p.idx.get(exit); sell = k !== undefined ? p.open[k] : p.close[at(p, exit)]; }
      return [{ symbol: p.symbol, score: p.close[b] / p.close[a] - 1, ret: sell / buy - 1 }];
    });
    if (scored.length < PICK) continue;
    const top = [...scored].sort((a, b) => b.score - a.score).slice(0, PICK);
    const s = step(top, prevS), e = step(scored, prevE);
    prevS = s.weights; prevE = e.weights;
    out.push({ entry: iso(entry), exit: iso(exit ?? days[days.length - 1]), strategy: s.net, strategyGross: s.gross, equal: e.net, universe: scored.map((x) => x.ret), held: top });
  }
  return out;
}

// ---- medidas ----
const annual = (r: number[]) => Math.pow(r.reduce((a, x) => a * (1 + x), 1), 12 / r.length) - 1;
function drawdown(r: number[]) {
  let v = 1, peak = 1, worst = 0;
  for (const x of r) { v *= 1 + x; peak = Math.max(peak, v); worst = Math.min(worst, v / peak - 1); }
  return worst;
}
let seed = 2024;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());

function placebo(): number[] {
  const start = Date.UTC(2012, 0, 2) / 1000;
  const days = Array.from({ length: 5300 }, (_, i) => start + i * 86400).filter((t) => ![0, 6].includes(new Date(t * 1000).getUTCDay()));
  return Array.from({ length: 20 }, () => {
    const fake = Array.from({ length: 120 }, (_, k) => {
      let price = 100;
      const size = Math.exp(gauss()), open: number[] = [], close: number[] = [], fin: number[] = [];
      for (const _ of days) { open.push(price); price *= Math.exp(0.022 * gauss()); close.push(price); fin.push(size * Math.exp(0.3 * gauss())); }
      return paper(`F${k}`, days, open, close, fin);
    });
    const m = simulate(fake);
    return annual(m.map((x) => x.strategy)) - annual(m.map((x) => x.equal));
  });
}

async function main() {
  const ibov = readFileSync(process.argv[2], 'utf8');
  const ib = JSON.parse(ibov) as [string, number][];
  const cdi: [string, number][] = [];
  for (const [from, to] of [['01/01/2012', '31/12/2020'], ['01/01/2021', '31/12/2026']]) {
    const res = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${from}&dataFinal=${to}`);
    if (!res.ok) throw new Error(`BCB respondeu ${res.status}`);
    for (const x of await res.json() as { data: string; valor: string }[]) cdi.push([x.data.split('/').reverse().join('-'), Number(x.valor) / 100]);
  }
  const papers = await load();
  const months = simulate(papers);
  const before = (day: string) => { let v = ib[0][1]; for (const [d, x] of ib) { if (d >= day) break; v = x; } return v; };
  const rows = months.map((m, i) => ({
    ...m,
    cdi: cdi.filter(([d]) => d >= m.entry && d < m.exit).reduce((a, [, r]) => a * (1 + r), 1) - 1,
    // fechamento da véspera de cada troca (no último mês, o último fechamento)
    ibov: (i + 1 === months.length ? ib.filter(([d]) => d <= m.exit).at(-1)![1] : before(m.exit)) / before(m.entry) - 1,
  }));
  const KEYS = ['strategy', 'equal', 'ibov', 'cdi'] as const;
  const periods = [['2013-2020', rows.filter((r) => r.entry < SPLIT)], [`2021-${rows.at(-1)!.entry.slice(0, 4)}`, rows.filter((r) => r.entry >= SPLIT)]] as const;
  const years = [...Map.groupBy(rows, (r) => r.entry.slice(0, 4))].map(([year, r]) => ({ year, ...Object.fromEntries(KEYS.map((k) => [k, r.reduce((a, x) => a * (1 + x[k]), 1) - 1])) as Record<(typeof KEYS)[number], number> }));

  const summary = periods.map(([name, r]) => {
    const ex = r.map((x) => x.strategy - x.equal), m = mean(ex), se = Math.sqrt(ex.reduce((a, x) => a + (x - m) ** 2, 0) / (ex.length - 1) / ex.length);
    const own = years.filter((y) => r.some((x) => x.entry.startsWith(y.year)));
    const best = own.reduce((a, b) => (b.strategy - b.equal > a.strategy - a.equal ? b : a)).year;
    const rest = r.filter((x) => !x.entry.startsWith(best));
    // 1.000 carteiras sorteadas, sem custo, contra a regra também sem custo
    const mine = annual(r.map((x) => x.strategyGross));
    let below = 0;
    for (let s = 0; s < 1000; s++) {
      const g = r.map((x) => { const u = [...x.universe]; let sum = 0; for (let k = 0; k < PICK; k++) { const j = k + Math.floor(rand() * (u.length - k)); [u[k], u[j]] = [u[j], u[k]]; sum += u[k]; } return sum / PICK; });
      if (annual(g) < mine) below++;
    }
    return {
      name, months: r.length,
      annual: Object.fromEntries(KEYS.map((k) => [k, annual(r.map((x) => x[k]))])) as Record<(typeof KEYS)[number], number>,
      drawdown: Object.fromEntries(KEYS.map((k) => [k, drawdown(r.map((x) => x[k]))])) as Record<(typeof KEYS)[number], number>,
      excessMonth: { mean: m, low: m - 1.96 * se, high: m + 1.96 * se },
      bestYear: best, withoutBest: annual(rest.map((x) => x.strategy)) - annual(rest.map((x) => x.equal)),
      beatsRandom: below / 1000,
    };
  });
  const fake = placebo();
  const checks = [
    { label: 'Rende mais que o CDI nos dois períodos', ok: summary.every((s) => s.annual.strategy > s.annual.cdi) },
    { label: 'Rende mais que o Ibovespa nos dois períodos', ok: summary.every((s) => s.annual.strategy > s.annual.ibov) },
    { label: 'Rende mais que os 50 em partes iguais nos dois períodos', ok: summary.every((s) => s.annual.strategy > s.annual.equal) },
    { label: 'Teste em preços aleatórios dentro de -2 a +2 pontos ao ano', ok: Math.abs(mean(fake)) <= 0.02 },
    { label: 'Continua à frente das partes iguais sem o melhor ano', ok: summary.every((s) => s.withoutBest > 0) },
  ];
  const result = {
    ran: new Date().toISOString().slice(0, 10), until: rows.at(-1)!.exit, periods: summary, years, checks,
    approved: checks.every((c) => c.ok), placebo: mean(fake),
  };
  writeFileSync(new URL('../../web/src/lib/forca-resultado.json', import.meta.url), JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify(result, null, 1));
  const held = rows.flatMap((r) => r.held.map((h) => ({ ...h, entry: r.entry }))).sort((a, b) => Math.abs(b.ret) - Math.abs(a.ret)).slice(0, 8);
  console.log('maiores variações mensais na carteira (conferir ajuste):', held.map((h) => `${h.symbol} ${h.entry} ${(h.ret * 100).toFixed(0)}%`).join(' | '));
  process.exit(0);
}
main();
