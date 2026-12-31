/**
 * As doze estratégias em preços sorteados, onde não há nada a explorar. Responde três perguntas sobre o teste, e nenhuma sobre as
 * estratégias: a régua dá vantagem perto de zero? com que frequência uma estratégia passa em tudo por sorte? e, se houvesse uma
 * vantagem de verdade, o teste a encontraria?
 *
 * O sorteio: cada pregão recebe a sessão de outro pregão qualquer, a mesma para todos os papéis e para o BOVA11. Assim ficam a
 * oscilação de cada papel, o formato dos candles, o volume e o quanto os papéis andam juntos; some só a ordem no tempo. Cada papel
 * fica com o retorno médio diário de todos.
 *
 * Uso (de web/): npx tsx ../estudo/estrategia/calibrar.ts sortear <pasta> <universos> <semente> <saída.csv>   (uma linha por universo e estratégia)
 *                npx tsx ../estudo/estrategia/calibrar.ts placebo <pasta> <saída.csv> [chaves]               (as 30 médias do placebo do app)
 *                npx tsx ../estudo/estrategia/calibrar.ts resumo <pasta> <placebo.csv> <saída.csv>...
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { brDayNo } from '../../web/src/lib/strategy';
import { EDGE_MIN_PP, meanStep, paperTrades, PLACEBO, rng, shuffleCandles, testStrategy, type Paper } from '../../web/src/lib/strategy-test';
import type { Candle } from '../../web/src/lib/types';
import { readBova, readUniverse } from './dados';
import { TWELVE } from './doze';

const [what, dir, ...opts] = process.argv.slice(2);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const load = () => ({ real: readUniverse(`${dir}/diario3.csv`), bova: readBova(`${dir}/bova.csv`) });

if (what === 'sortear') {
  const [runs, seed0, out] = [Number(opts[0]), Number(opts[1]), opts[2]], { real, bova } = load();
  type Block = { gap: number; hi: number; lo: number; cl: number; volume: number };
  const blocks = (c: Candle[]) => new Map(c.slice(1).map((x, i): [number, Block] => [brDayNo(x.time), { gap: x.open / c[i].close, hi: x.high / x.open, lo: x.low / x.open, cl: x.close / x.open, volume: x.volume }]));
  const average = meanStep(real), byPaper = real.map((p) => ({ p, map: blocks(p.candles), drift: average / meanStep([p]) })), market = blocks(bova);
  const calendar = [...new Set(real.flatMap((p) => p.candles.map((x) => brDayNo(x.time))))].sort((a, b) => a - b).filter((d) => market.has(d));
  const rebuild = (c: Candle[], map: Map<number, Block>, source: Map<number, number>, rand: () => number, drift: number): Candle[] => {
    const own = [...map.values()], made: Candle[] = [c[0]];
    let prev = c[0].close;
    for (let i = 1; i < c.length; i++) {
      const b = map.get(source.get(brDayNo(c[i].time)) ?? -1) ?? own[Math.floor(rand() * own.length)]; // papel sem negócio naquele pregão
      const open = prev * b.gap * drift, close = open * b.cl;
      made.push({ time: c[i].time, open, high: open * b.hi, low: open * b.lo, close, volume: b.volume });
      prev = close;
    }
    return made;
  };
  for (let r = 0; r < runs; r++) {
    const rand = rng(seed0 * 1_000_003 + r), source = new Map(calendar.map((d) => [d, calendar[Math.floor(rand() * calendar.length)]]));
    const papers: Paper[] = byPaper.map(({ p, map, drift }) => ({ ...p, candles: rebuild(p.candles, map, source, rand, drift) })), index = rebuild(bova, market, source, rand, 1);
    for (const s of TWELVE) {
      const t = testStrategy(papers, s.def, 'universe', { timeframe: '1d', bova: index, placebo: false });
      appendFileSync(out, [`${seed0}-${r}`, s.key, t.n, t.meanPct, t.ruler.edgePct, t.ruler.ciLow, t.halves.firstEdgePct, t.halves.secondEdgePct, t.halves.withoutBestYearEdgePct].join(',') + '\n');
    }
  }
}

if (what === 'placebo') {
  // a mesma receita de strategy-test.ts (placeboMeans), com os preços reais: o limite que a média tem de passar
  const { real, bova } = load(), all = meanStep(real), step = Math.max(1, real.length / PLACEBO.universePapers);
  const pick = Array.from({ length: Math.min(real.length, PLACEBO.universePapers) }, (_, k) => real[Math.floor(k * step)]).map((p) => ({ p, drift: all / meanStep([p]) }));
  for (const s of TWELVE.filter((x) => opts.length < 2 || opts.slice(1).includes(x.key))) {
    const means = Array.from({ length: PLACEBO.universeRuns }, (_, r) => mean(pick.flatMap(({ p, drift }, k) => paperTrades(shuffleCandles(p.candles, rng(7919 * (r + 1) + k), drift), s.def, p.eligible, bova).trades.map((t) => t.retPct))));
    appendFileSync(opts[0], [s.key, ...means].join(',') + '\n');
  }
}

if (what === 'resumo') {
  const rows = (f: string) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => l.split(','));
  const limit = new Map(rows(opts[0]).map(([key, ...m]) => { const v = m.map(Number).sort((a, b) => a - b); return [key, v[Math.ceil(PLACEBO.beats * v.length) - 1]]; }));
  const data = opts.slice(1).flatMap(rows).map(([, key, ...x]) => ({ key, v: x.map(Number) }));
  // somar d a cada operação soma d a todos os números que os critérios olham
  const ok = (key: string, [, m, edge, low, a, b, rest]: number[], d: number) => m + d > 0 && edge + d >= EDGE_MIN_PP && low + d > 0 && Math.min(a, b, rest) + d > 0 && m + d > limit.get(key)!;
  const DELTAS = [0, 0.3, 0.5, 0.75, 1, 1.5, 2, 3];
  console.log(`estratégia | universos | operações | vantagem sem nada a explorar (± erro) | intervalo de 95% passa de zero | aprovada com uma vantagem plantada de ${DELTAS.map((d) => d.toFixed(2)).join(' / ')} p.p.`);
  let passed = 0, tests = 0;
  for (const { key } of TWELVE) {
    const x = data.filter((r) => r.key === key), e = x.map((r) => r.v[2]), m = mean(e), sd = Math.sqrt(mean(e.map((y) => (y - m) ** 2)) * (e.length / Math.max(1, e.length - 1)));
    const at0 = x.filter((r) => ok(key, r.v, 0)).length; passed += at0; tests += x.length;
    console.log(`${key.padEnd(21)} | ${x.length} | ${Math.round(mean(x.map((r) => r.v[0])))} | ${m >= 0 ? '+' : ''}${m.toFixed(3)} ± ${(sd / Math.sqrt(e.length)).toFixed(3)} | ${((x.filter((r) => r.v[3] > 0).length / x.length) * 100).toFixed(1)}% | ${DELTAS.map((d) => `${Math.round((x.filter((r) => ok(key, r.v, d)).length / x.length) * 100)}%`).join(' / ')}`);
  }
  console.log(`por sorte: ${passed} aprovações em ${tests} testes (${((passed / tests) * 100).toFixed(2)}%)`);
}
