/** Roda o funil descrito em criterios.md. Uso (na pasta web): npx tsx ../estudo/funil/rodar.ts */
import { readB3Zip } from '../../web/src/lib/cotahist-import';
import { parseScanLine, type ScanRow } from '../../web/src/lib/scan';
import { INDICATORS, type IndicatorId } from '../../web/src/lib/indicators';

const FIRST = 2012, MIN = 252, TOP = 50, COST = 0.002, SPLIT = 2021;
const RULES: IndicatorId[] = ['donchian', 'rsi', 'bb'];
const ALPHA = 0.05 / RULES.length, BOOT = 5000;

type Paper = { symbol: string; time: number[]; open: number[]; close: number[]; eligible: boolean[]; avg: number[]; sig: Record<string, number[]> };
type Trade = { symbol: string; year: number; month: string; days: number; ret: number; edge: number };

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const yearOf = (t: number) => new Date(t * 1000).getUTCFullYear();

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
  const papers: Paper[] = [];
  for (const [symbol, rows] of bySymbol) {
    if (rows.length < MIN) continue;
    rows.sort((a, b) => a.time - b.time);
    const factor = new Array<number>(rows.length).fill(1);
    for (let i = rows.length - 1, f = 1; i >= 0; i--) {
      factor[i] = f;
      if (i > 0 && rows[i].dismes !== rows[i - 1].dismes) f *= rows[i].open / rows[i - 1].close;
    }
    const candles = rows.map((r, i) => ({ time: r.time, open: r.open * factor[i], high: r.high * factor[i], low: r.low * factor[i], close: r.close * factor[i], volume: r.volume / factor[i] }));
    let sum = 0;
    const avg = rows.map((r, i) => { sum += r.financial - (i >= 20 ? rows[i - 20].financial : 0); return sum / 20; });
    papers.push({
      symbol, time: candles.map((c) => c.time), open: candles.map((c) => c.open), close: candles.map((c) => c.close),
      avg, eligible: rows.map(() => false), sig: Object.fromEntries(RULES.map((id) => [id, INDICATORS[id].signals(candles)])),
    });
  }
  // os TOP de maior volume em cada dia, entre os que já têm um ano de pregões
  const byDay = new Map<number, [Paper, number][]>();
  for (const p of papers) for (let i = MIN - 1; i < p.time.length; i++) (byDay.get(p.time[i]) ?? byDay.set(p.time[i], []).get(p.time[i])!).push([p, i]);
  for (const list of byDay.values()) for (const [p, i] of list.sort((a, b) => b[0].avg[b[1]] - a[0].avg[a[1]]).slice(0, TOP)) p.eligible[i] = true;
  return papers;
}

function trades(p: Paper, rule: IndicatorId): Trade[] {
  const sig = p.sig[rule], n = p.time.length, out: Trade[] = [];
  const base = new Map<string, number>();
  /** Média do papel no ano, entrando em cada dia elegível e segurando `days` pregões. */
  const random = (year: number, days: number) => {
    const key = `${year}|${days}`;
    let v = base.get(key);
    if (v === undefined) {
      const r: number[] = [];
      for (let i = 0; i + 1 < n; i++) {
        if (!p.eligible[i] || yearOf(p.time[i + 1]) !== year) continue;
        const j = i + 1 + days;
        r.push((j < n ? p.open[j] : p.close[n - 1]) / p.open[i + 1] - 1 - COST);
      }
      base.set(key, (v = mean(r)));
    }
    return v;
  };
  for (let i = 0; i + 1 < n; i++) {
    if (!(sig[i] > 0) || !p.eligible[i]) continue;
    const entry = i + 1;
    let k = entry;
    while (k < n - 1 && !(sig[k] < 0)) k++;
    const exitAtOpen = sig[k] < 0 && k + 1 < n;
    const exit = exitAtOpen ? k + 1 : n - 1;
    const ret = (exitAtOpen ? p.open[exit] : p.close[exit]) / p.open[entry] - 1 - COST;
    const year = yearOf(p.time[entry]), days = exit - entry;
    out.push({ symbol: p.symbol, year, month: new Date(p.time[entry] * 1000).toISOString().slice(0, 7), days, ret, edge: ret - random(year, days) });
    i = exit - 1; // o próximo sinal só vale depois de sair
  }
  return out;
}

/** Intervalo da média reamostrando meses inteiros (operações do mesmo mês andam juntas). Semente fixa. */
function interval(t: Trade[], key: 'edge' | 'ret'): [number, number] {
  const months = [...Map.groupBy(t, (x) => x.month).values()].map((m) => [m.reduce((a, x) => a + x[key], 0), m.length]);
  let seed = 12345;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const stats: number[] = [];
  for (let b = 0; b < BOOT; b++) {
    let s = 0, c = 0;
    for (let i = 0; i < months.length; i++) { const m = months[Math.floor(rand() * months.length)]; s += m[0]; c += m[1]; }
    stats.push(s / c);
  }
  stats.sort((a, b) => a - b);
  return [stats[Math.floor((ALPHA / 2) * BOOT)], stats[Math.floor((1 - ALPHA / 2) * BOOT) - 1]];
}

const pct = (x: number) => (x * 100).toFixed(2);

// ---------------- Conferência feita DEPOIS de ver o resultado (não muda os critérios) ----------------

/** Preços aleatórios (sem nada a explorar): uma régua honesta tem de dar vantagem perto de zero. */
function placebo() {
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
  const fake: Paper[] = Array.from({ length: 200 }, (_, k) => {
    const time: number[] = [], candles = [];
    let price = 100;
    for (let i = 0; i < 3750; i++) {
      const open = price;
      price = open * Math.exp(0.025 * gauss());
      time.push(Date.UTC(2012, 0, 1) / 1000 + Math.floor(i * 1.4) * 86400);
      candles.push({ time: time[i], open, high: Math.max(open, price), low: Math.min(open, price), close: price, volume: 1 });
    }
    return { symbol: `F${k}`, time, open: candles.map((c) => c.open), close: candles.map((c) => c.close), avg: [], eligible: time.map((_, i) => i >= MIN), sig: Object.fromEntries(RULES.map((id) => [id, INDICATORS[id].signals(candles)])) };
  });
  console.log('\n#### PLACEBO: 200 papéis de preços aleatórios, com a régua do critério');
  for (const rule of RULES) {
    const t = fake.flatMap((p) => trades(p, rule));
    console.log(`${INDICATORS[rule].label}: ops=${t.length} vantagem=${pct(mean(t.map((x) => x.edge)))}%`);
  }
}

/** Régua sem olhar para o futuro: os outros papéis da lista, comprados NO MESMO DIA e segurados o mesmo tempo. */
function sameDay(papers: Paper[]) {
  const byDay = new Map<number, [Paper, number][]>();
  for (const p of papers) for (let i = 0; i + 1 < p.time.length; i++) if (p.eligible[i]) (byDay.get(p.time[i]) ?? byDay.set(p.time[i], []).get(p.time[i])!).push([p, i]);
  const cache = new Map<string, number>();
  const market = (day: number, h: number) => {
    const key = `${day}|${h}`;
    let v = cache.get(key);
    if (v === undefined) cache.set(key, (v = mean(byDay.get(day)!.map(([p, i]) => { const j = i + 1 + h; return (j < p.time.length ? p.open[j] : p.close[p.time.length - 1]) / p.open[i + 1] - 1 - COST; }))));
    return v;
  };
  const report = (label: string, t: Trade[]) => {
    for (const [name, part] of [['antigo', t.filter((x) => x.year < SPLIT)], ['recente', t.filter((x) => x.year >= SPLIT)]] as const) {
      const [lo, hi] = interval(part, 'edge');
      console.log(`${label} ${name}: ops=${part.length} média=${pct(mean(part.map((x) => x.ret)))}% vantagem=${pct(mean(part.map((x) => x.edge)))} intervalo=${pct(lo)}..${pct(hi)}`);
    }
  };
  for (const rule of RULES) {
    const out: Trade[] = [], fixed: Record<number, Trade[]> = { 20: [], 60: [] };
    for (const p of papers) {
      const n = p.time.length, index = new Map(p.time.map((t, i) => [t, i]));
      // mesmas operações da regra, nova régua
      for (let i = 0; i + 1 < n; i++) {
        if (!(p.sig[rule][i] > 0) || !p.eligible[i]) continue;
        let k = i + 1;
        while (k < n - 1 && !(p.sig[rule][k] < 0)) k++;
        const atOpen = p.sig[rule][k] < 0 && k + 1 < n, exit = atOpen ? k + 1 : n - 1;
        const ret = (atOpen ? p.open[exit] : p.close[exit]) / p.open[i + 1] - 1 - COST;
        const meta = { symbol: p.symbol, year: yearOf(p.time[i + 1]), month: new Date(p.time[i + 1] * 1000).toISOString().slice(0, 7) };
        out.push({ ...meta, days: exit - i - 1, ret, edge: ret - market(p.time[index.get(p.time[i])!], exit - i - 1) });
        i = exit - 1;
      }
      // só a entrada: prazo fixo, sem a saída escolher o tamanho
      for (const h of [20, 60]) for (let i = 0; i + 1 + h < n; i++) {
        if (!(p.sig[rule][i] > 0) || !p.eligible[i]) continue;
        const ret = p.open[i + 1 + h] / p.open[i + 1] - 1 - COST;
        fixed[h].push({ symbol: p.symbol, year: yearOf(p.time[i + 1]), month: new Date(p.time[i + 1] * 1000).toISOString().slice(0, 7), days: h, ret, edge: ret - market(p.time[i], h) });
        i += h;
      }
    }
    console.log(`\n== ${INDICATORS[rule].label} · contra o mesmo dia`);
    report('regra completa', out);
    report('entrada + 20 pregões', fixed[20]);
    report('entrada + 60 pregões', fixed[60]);
  }
}

async function main() {
  const papers = await load();
  console.log('papéis com um ano ou mais:', papers.length, '| já estiveram entre os 50:', papers.filter((p) => p.eligible.some(Boolean)).length);
  console.log('último pregão:', new Date(Math.max(...papers.map((p) => p.time.at(-1)!)) * 1000).toISOString().slice(0, 10));
  for (const rule of RULES) {
    const all = papers.flatMap((p) => trades(p, rule));
    const old = all.filter((t) => t.year < SPLIT), recent = all.filter((t) => t.year >= SPLIT);
    console.log(`\n== ${INDICATORS[rule].label}`);
    for (const [name, t] of [['antigo', old], ['recente', recent]] as const) {
      const rets = t.map((x) => x.ret).sort((a, b) => a - b), [lo, hi] = interval(t, 'edge');
      console.log(`${name}: ops=${t.length} média=${pct(mean(rets))}% mediana=${pct(rets[rets.length >> 1])}% ganhas=${pct(mean(rets.map((r) => (r > 0 ? 1 : 0))))}% pregões=${mean(t.map((x) => x.days)).toFixed(1)} pior=${pct(rets[0])}% vantagem=${pct(mean(t.map((x) => x.edge)))} intervalo=${pct(lo)}..${pct(hi)}`);
    }
    const papersRecent = [...Map.groupBy(recent, (x) => x.symbol).values()].filter((t) => t.length >= 5);
    const share = mean(papersRecent.map((t) => (mean(t.map((x) => x.edge)) > 0 ? 1 : 0)));
    const years = [...Map.groupBy(recent, (x) => x.year)].map(([y, t]) => ({ y, n: t.length, ret: mean(t.map((x) => x.ret)), edge: mean(t.map((x) => x.edge)) })).sort((a, b) => a.y - b.y);
    const best = years.reduce((a, b) => (b.edge > a.edge ? b : a)).y;
    const without = mean(recent.filter((x) => x.year !== best).map((x) => x.edge));
    console.log(`papéis (5+ ops): ${papersRecent.length}, com vantagem: ${pct(share)}% | sem o melhor ano (${best}): ${pct(without)}`);
    console.log('por ano (recente):', years.map((x) => `${x.y} n=${x.n} ret=${pct(x.ret)} vant=${pct(x.edge)}`).join(' | '));
    const edge = (t: Trade[]) => mean(t.map((x) => x.edge)), ret = (t: Trade[]) => mean(t.map((x) => x.ret));
    const checks = [
      old.length >= 100 && recent.length >= 100,
      ret(old) > 0 && ret(recent) > 0,
      edge(old) >= 0.003 && edge(recent) >= 0.003,
      interval(recent, 'edge')[0] > 0,
      share > 0.5,
      without > 0,
    ];
    console.log('critérios:', checks.map((ok, i) => `${i + 1}=${ok ? 'passa' : 'FALHA'}`).join(' '), '→', checks.every(Boolean) ? 'APROVADA' : 'reprovada');
  }
  placebo();
  sameDay(papers);
  process.exit(0);
}
main();
