/**
 * Candles de 5 minutos das ações mais negociadas, guardados para sempre (o Yahoo só entrega os últimos 60 pregões). Funções puras: cada
 * pregão é conferido com o arquivo oficial da B3 antes de ser guardado, e fica com preços nominais, como o arquivo.
 */
import { brDayNo } from './strategy';
import type { Candle } from './types';

export const TOP = 50;
// Medidos em 60 pregões das 50 ações: os preços do Yahoo passam no máximo 1,5% da faixa oficial, e ela é até 6,4% mais larga que a
// dele, porque ele não traz os leilões. Em 94% dos dias as duas são iguais, com folga de 0,5%.
const OUTSIDE = 0.02;
const WIDER = 0.12;
const SAME = 0.005;

/** O pregão no arquivo da B3. `symbol`: o código do papel naquele dia. */
export type OfficialDay = { symbol: string; high: number; low: number };
export type Session = { day: number; symbol: string; candles: Candle[] };

/** Entre quais valores está a proporção do dia: a das mínimas e a das máximas. */
type Range = { day: number; down: number; up: number };

/**
 * Por quanto multiplicar os preços do Yahoo em cada dia para voltar aos nominais: 1, ou a proporção de um desdobramento, grupamento ou
 * bonificação que veio depois (o Yahoo ajusta o passado). Quando a máxima e a mínima concordam, elas dizem a proporção. Quando um leilão
 * alargou a faixa oficial, vale a do dia vizinho, se couber nela. Sem o dia na resposta: os preços não são os deste pregão.
 */
export function scales(ranges: Range[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of ranges) {
    const mid = (r.down + r.up) / 2;
    if (Math.abs(r.up / r.down - 1) <= SAME) out.set(r.day, Math.abs(mid - 1) <= OUTSIDE ? 1 : mid);
  }
  // dias da mesma proporção dizem quase o mesmo número: vale o do meio, que é o exato
  const sure = [...out].map(([day, k]): [number, number] => {
    const like = [...out.values()].filter((x) => Math.abs(x / k - 1) < 0.01).sort((a, b) => a - b);
    return [day, like[like.length >> 1]];
  });
  for (const [day, k] of sure) out.set(day, k);
  for (const r of ranges) {
    if (out.has(r.day) || r.up / r.down - 1 > WIDER) continue;
    const near = sure.length ? [...sure].sort((a, b) => Math.abs(a[0] - r.day) - Math.abs(b[0] - r.day)) : [[-1, 1]];
    // os vizinhos de antes e de depois: só diferem na véspera e no dia de um desdobramento
    const both = [near.find(([d]) => d < r.day), near.find(([d]) => d > r.day)].flatMap((x) => (x ? [x[1]] : []));
    const fits = (slack: number) => both.find((k) => k >= r.down * (1 - slack) && k <= r.up * (1 + slack));
    const k = fits(0.001) ?? fits(OUTSIDE);
    if (k != null) out.set(r.day, k);
  }
  return out;
}

const cents = (n: number) => Math.round(n * 1e4) / 1e4; // o Yahoo manda 38,59000015

/** Os pregões que dá para guardar, e os que não batem com o arquivo. Um dia que ainda não está no arquivo (o de hoje) fica para depois. */
export function sessionsOf(candles: Candle[], official: Map<number, OfficialDay>): { good: Session[]; bad: number[] } {
  const days = new Map<number, Candle[]>();
  for (const c of candles) { const d = brDayNo(c.time); (days.get(d) ?? days.set(d, []).get(d)!).push(c); }
  const known = [...days].flatMap(([day, list]) => (official.has(day) ? [{ day, list, o: official.get(day)! }] : []));
  const k = scales(known.map(({ day, list, o }) => ({ day, up: o.high / Math.max(...list.map((c) => c.high)), down: o.low / Math.min(...list.map((c) => c.low)) })));
  return {
    good: known.flatMap(({ day, list, o }) => {
      const f = k.get(day);
      return f == null ? [] : [{ day, symbol: o.symbol, candles: list.map((c) => ({
        time: c.time, open: cents(c.open * f), high: cents(c.high * f), low: cents(c.low * f), close: cents(c.close * f), volume: Math.round(c.volume / f) })) }];
    }),
    bad: known.filter(({ day }) => !k.has(day)).map(({ day }) => day),
  };
}
