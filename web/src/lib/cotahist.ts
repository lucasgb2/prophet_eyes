/** Séries históricas da B3 (COTAHIST): linhas de largura fixa, só o diário, preços nominais (sem ajuste). Funções puras. */
import type { Candle } from './types';

/** Evento societário marcado pela B3: B, bonificação ou desdobramento; C, cisão. A marca se repete por alguns pregões. */
export type Event = 'B' | 'C';
export type HistRow = Candle & { symbol: string; dismes: number; event?: Event | null };
/** A: ação ou unit do lote padrão. F: fundo (ETF, FII, Fiagro). B: BDR. X: o resto do mercado à vista, como ações em recuperação judicial. */
export type Kind = 'A' | 'F' | 'B' | 'X';
export type DailyRow = HistRow & { financial: number; kind: Kind };

const price = (s: string, factor: number) => Number(s) / 100 / factor;

/** A marca de evento da especificação ("ON  EDB NM"). Bonificação junto com grupamento (EBG) fica de fora: um pode desfazer o outro. */
export function eventOf(l: string): Event | null {
  const mark = l.slice(39, 49).split(/\s+/).find((x) => /^E[A-Z]{1,3}$/.test(x)) ?? '';
  return mark.includes('C') ? 'C' : mark.includes('B') && !mark.includes('G') ? 'B' : null;
}

/** Registro 01 do mercado à vista (TPMERC 010); outras linhas devolvem null. */
export function parseLine(l: string, wanted?: Set<string>): HistRow | null {
  if (l.length < 245 || !l.startsWith('01') || l.slice(24, 27) !== '010') return null;
  const symbol = l.slice(12, 24).trim();
  if (wanted && !wanted.has(symbol)) return null;
  const y = +l.slice(2, 6), m = +l.slice(6, 8), d = +l.slice(8, 10), factor = Number(l.slice(210, 217)) || 1;
  // mesmo carimbo dos candles diários da brapi: 00:00 de Brasília (03:00 UTC)
  const time = Date.UTC(y, m - 1, d, 3) / 1000;
  const row = {
    symbol, time, open: price(l.slice(56, 69), factor), high: price(l.slice(69, 82), factor), low: price(l.slice(82, 95), factor),
    close: price(l.slice(108, 121), factor), volume: Number(l.slice(152, 170)), dismes: Number(l.slice(242, 245)), event: eventOf(l),
  };
  return Number.isFinite(time) && row.close > 0 && row.open > 0 ? row : null;
}

/**
 * Tipo do papel de uma linha. null: não é um papel que se acompanha (direitos e recibos de subscrição, bônus e a liquidação das
 * opções de índice). Quem decide é a especificação: até meados de 2022 os BDRs vinham no lote padrão (CODBDI 02), e em 2019
 * alguns ETFs também.
 */
export function kindOf(l: string): Kind | null {
  const bdi = l.slice(10, 12), spec = l.slice(39, 49);
  if (bdi === '10' || /^(DIR|REC|BNS|IBO|IBX|SML)/.test(spec)) return null;
  if (spec.startsWith('DR')) return 'B';
  if (/^(CI|CPA|FID)/.test(spec)) return 'F';
  return bdi === '02' && /^(ON|PN|UNT)/.test(spec) ? 'A' : 'X';
}

/** Linha de qualquer papel do mercado à vista, com o tipo e o volume financeiro (R$). */
export function parseDaily(l: string): DailyRow | null {
  const r = parseLine(l), kind = r && kindOf(l);
  return kind ? { ...r, kind, financial: Number(l.slice(170, 188)) / 100 } : null;
}

/** Nome para a busca de papéis: "PETROBRAS PN", "ISHARES BOVA ETF", "APPLE BDR", "FII CSHG LOG". */
export function nameOf(l: string, kind: Kind): string {
  const name = l.slice(27, 39).trim().replace(/\s+/g, ' '), type = kind === 'B' ? 'BDR' : kind === 'F' ? (l.slice(10, 12) === '14' ? 'ETF' : '') : l.slice(39, 49).split(' ')[0];
  return `${name} ${type}`.trim();
}

// proporções usuais de desdobramento, grupamento e bonificação grande (preço novo / preço antigo)
const TIMES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 100];
const RATIOS = [...TIMES.map((k) => 1 / k), 2 / 3, 5 / 7, 3 / 2, ...TIMES]; // 5/7: bonificação de 40%

export type Split = { time: number; ratio: number };

/** Salto de abertura grande demais para um pregão comum: candidato a desdobramento/grupamento. */
const bigJump = (jump: number) => jump <= 0.72 || jump >= 1.4;
/**
 * Um papel parado há mais tempo que isto pode voltar com outro preço só pelo mercado, e um dividendo no meio já muda o número de
 * distribuição: BDRs que não negociaram de março a setembro de 2020 voltaram 50% a 100% mais caros. Aí só conta como evento cair
 * quase à metade ou menos, ou triplicar.
 */
const IDLE_S = 15 * 86400;
const idleJump = (jump: number) => jump <= 0.55 || jump >= 3;
/**
 * Bonificação pela marca da B3: [abertura até esta fração do fechamento anterior, ações novas para cada uma]. O arquivo não traz a
 * proporção; estas são as usuais, e nos papéis conferidos com o Yahoo o erro médio no preço antigo caiu de 11,9% para 1,1%.
 */
const BONUS = [[0.79, 0.3], [0.81, 0.25], [0.86, 0.2], [0.94, 0.1], [0.98, 0.05]];

/**
 * O degrau entre dois pregões: quanto muda o preço, e se muda também a quantidade de ações. null: não há o que ajustar. Só conta quando
 * a B3 muda o número de distribuição (houve um evento) e a abertura salta muito, ou é o primeiro pregão com a marca de bonificação ou
 * de cisão. Salto grande numa proporção típica: desdobramento ou grupamento. Para cima, fora das típicas: grupamento incomum (120 para
 * 1), e o próprio salto é a proporção. Para baixo, fora das típicas: cisão ou devolução de capital (LAME4, que virou parte de AMER3):
 * quem tinha o papel recebeu a diferença, então o degrau sai do preço, mas a quantidade de ações é a mesma e o volume fica.
 */
function stepOf(prev: HistRow, r: HistRow): { ratio: number; shares: boolean } | null {
  if (prev.dismes === r.dismes) return null;
  const jump = r.open / prev.close, idle = r.time - prev.time > IDLE_S;
  if ((idle ? idleJump : bigJump)(jump)) {
    const near = RATIOS.reduce((a, b) => (Math.abs(Math.log(jump / b)) < Math.abs(Math.log(jump / a)) ? b : a));
    const typical = Math.abs(Math.log(jump / near)) <= 0.12;
    return { ratio: typical ? near : jump, shares: typical || jump > 1 };
  }
  const mark = idle || r.event === prev.event ? null : r.event;
  const bonus = mark === 'B' ? BONUS.find(([max]) => jump <= max)?.[1] : null;
  if (bonus) return { ratio: 1 / (1 + bonus), shares: true };
  return mark === 'C' && jump <= 0.98 ? { ratio: jump, shares: false } : null;
}

/**
 * Ajusta o passado por desdobramento, grupamento, bonificação e cisão (stepOf). Dividendos e direitos de subscrição NÃO são ajustados.
 * `rows` em ordem de data, de um único papel.
 */
export function adjustSplits(rows: HistRow[]): { candles: Candle[]; splits: Split[] } {
  const splits: Split[] = [];
  const out: Candle[] = [];
  let factor = 1, shares = 1; // acumulados, aplicados de trás para frente: no preço e na quantidade
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    out.push({ time: r.time, open: r.open * factor, high: r.high * factor, low: r.low * factor, close: r.close * factor, volume: Math.round(r.volume / shares) });
    const step = i ? stepOf(rows[i - 1], r) : null;
    if (!step) continue;
    factor *= step.ratio;
    if (step.shares) shares *= step.ratio;
    splits.push({ time: r.time, ratio: step.ratio });
  }
  return { candles: out.reverse(), splits: splits.reverse() };
}
