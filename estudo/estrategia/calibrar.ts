/**
 * As dez estratégias do catálogo em preços sorteados, onde não há nada a explorar. Responde duas perguntas antes de olhar
 * os preços reais: a régua dá vantagem perto de zero? e com que frequência uma estratégia passa em todos os critérios por
 * sorte?
 *
 * O sorteio: cada pregão recebe a sessão de outro pregão qualquer, a mesma para todos os papéis e para o BOVA11. Assim
 * ficam a oscilação de cada papel, o formato dos candles, o volume e o quanto os papéis andam juntos; some só a ordem no
 * tempo. Cada papel fica com o retorno médio diário de todos.
 *
 * Uso: npx tsx ../estudo/estrategia/calibrar.ts scan.csv bova.json [universos] [semente]
 */
import { brDayNo } from '../../web/src/lib/strategy';
import { CATALOG } from '../../web/src/lib/strategy-catalog';
import { meanStep, rng, testStrategy, type Paper } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';
import { readBova, readUniverse } from './dados';

const [csv, json, runs = '10', seed0 = '1'] = process.argv.slice(2);
const real = readUniverse(csv), bova = readBova(json);

type Block = { gap: number; hi: number; lo: number; cl: number; volume: number };
const blocks = (c: Candle[]) => new Map(c.slice(1).map((x, i): [number, Block] => [brDayNo(x.time), { gap: x.open / c[i].close, hi: x.high / x.open, lo: x.low / x.open, cl: x.close / x.open, volume: x.volume }]));
const average = meanStep(real);
const byPaper = real.map((p) => ({ p, map: blocks(p.candles), drift: average / meanStep([p]) })), market = blocks(bova);
const calendar = [...new Set(real.flatMap((p) => p.candles.map((x) => brDayNo(x.time))))].sort((a, b) => a - b).filter((d) => market.has(d));

function rebuild(c: Candle[], map: Map<number, Block>, source: Map<number, number>, rand: () => number, drift: number): Candle[] {
  const own = [...map.values()], out: Candle[] = [c[0]];
  let prev = c[0].close;
  for (let i = 1; i < c.length; i++) {
    const b = map.get(source.get(brDayNo(c[i].time)) ?? -1) ?? own[Math.floor(rand() * own.length)]; // papel sem negócio naquele pregão
    const open = prev * b.gap * drift, close = open * b.cl;
    out.push({ time: c[i].time, open, high: open * b.hi, low: open * b.lo, close, volume: b.volume });
    prev = close;
  }
  return out;
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const stats = CATALOG.map((t) => ({ t, edges: [] as number[], n: [] as number[], passed: 0, /** Também acima do BOVA11: o sexto critério, até 30/12/2026. */ withBova: 0, tests: 0, only: {} as Record<string, number> }));
for (let r = 0; r < Number(runs); r++) {
  const rand = rng(Number(seed0) * 1_000_003 + r);
  const source = new Map(calendar.map((d) => [d, calendar[Math.floor(rand() * calendar.length)]]));
  const papers: Paper[] = byPaper.map(({ p, map, drift }) => ({ ...p, candles: rebuild(p.candles, map, source, rand, drift) }));
  const index = rebuild(bova, market, source, rand, 1);
  for (const s of stats) {
    const quick = testStrategy(papers, s.t.def, 'universe', { timeframe: '1d', bova: index, placebo: false });
    s.edges.push(quick.ruler.edgePct ?? 0); s.n.push(quick.n); s.tests++;
    const above = (quick.bova?.edgePct ?? 0) > 0;
    for (const id of [...quick.criteria.flatMap((c) => (c.ok ? c.id : [])), ...(above ? ['bova'] : [])]) s.only[id] = (s.only[id] ?? 0) + 1;
    // o placebo é a parte lenta: só interessa a quem passou em todo o resto
    if (quick.criteria.every((c) => c.ok || c.id === 'placebo') && testStrategy(papers, s.t.def, 'universe', { timeframe: '1d', bova: index }).verdict === 'aprovada') { s.passed++; if (above) s.withBova++; }
  }
  console.error(`universo ${r + 1} de ${runs}`);
}
console.log('estratégia | operações por universo | vantagem média (p.p.) ± erro | passou em cada critério (sem o placebo) | aprovada');
for (const s of stats) {
  const m = mean(s.edges), sd = Math.sqrt(mean(s.edges.map((x) => (x - m) ** 2)) * (s.edges.length / (s.edges.length - 1)));
  console.log(`${s.t.key} | ${Math.round(mean(s.n))} | ${m.toFixed(3)} ± ${(sd / Math.sqrt(s.edges.length)).toFixed(3)} | ${['media', 'regua', 'intervalo', 'metades', 'bova'].map((k) => `${k} ${s.only[k] ?? 0}`).join(', ')} de ${s.tests} | ${s.passed} (${s.withBova} também acima do BOVA11)`);
}
const tests = stats.reduce((a, s) => a + s.tests, 0), passed = stats.reduce((a, s) => a + s.passed, 0), withBova = stats.reduce((a, s) => a + s.withBova, 0);
console.log(`total: ${passed} aprovações em ${tests} testes (${withBova} se o BOVA11 fosse critério); vantagem média geral ${mean(stats.flatMap((s) => s.edges)).toFixed(3)} p.p.`);
