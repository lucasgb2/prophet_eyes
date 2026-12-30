/** Séries históricas da B3 (COTAHIST): linhas de largura fixa, só o diário, preços nominais (sem ajuste). Funções puras. */
import type { Candle } from './types';

export type HistRow = Candle & { symbol: string; dismes: number };
/** A: ação ou unit do lote padrão. F: fundo (ETF, FII, Fiagro). B: BDR. X: o resto do mercado à vista, como ações em recuperação judicial. */
export type Kind = 'A' | 'F' | 'B' | 'X';
export type DailyRow = HistRow & { financial: number; kind: Kind };

const price = (s: string, factor: number) => Number(s) / 100 / factor;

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
    close: price(l.slice(108, 121), factor), volume: Number(l.slice(152, 170)), dismes: Number(l.slice(242, 245)),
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
 * Ajusta o passado por eventos societários grandes: só quando a B3 muda o número de distribuição (houve um evento) E a abertura
 * salta muito. Salto numa proporção típica: desdobramento ou grupamento. Para cima, fora das típicas: grupamento incomum (120 para
 * 1), e o próprio salto é a proporção. Para baixo, fora das típicas: cisão ou devolução de capital (LAME4, que virou parte de
 * AMER3): quem tinha o papel recebeu a diferença, então o degrau sai do preço, mas a quantidade de ações é a mesma e o volume
 * fica. Dividendos e bonificações pequenas NÃO são ajustados. `rows` em ordem de data, de um único papel.
 */
export function adjustSplits(rows: HistRow[]): { candles: Candle[]; splits: Split[] } {
  const splits: Split[] = [];
  const out: Candle[] = [];
  let factor = 1, shares = 1; // acumulados, aplicados de trás para frente: no preço e na quantidade
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    out.push({ time: r.time, open: r.open * factor, high: r.high * factor, low: r.low * factor, close: r.close * factor, volume: Math.round(r.volume / shares) });
    const prev = rows[i - 1];
    if (!prev || prev.dismes === r.dismes) continue;
    const jump = r.open / prev.close;
    if (!(r.time - prev.time > IDLE_S ? idleJump : bigJump)(jump)) continue;
    const near = RATIOS.reduce((a, b) => (Math.abs(Math.log(jump / b)) < Math.abs(Math.log(jump / a)) ? b : a));
    const typical = Math.abs(Math.log(jump / near)) <= 0.12, ratio = typical ? near : jump;
    factor *= ratio;
    if (typical || jump > 1) shares *= ratio;
    splits.push({ time: r.time, ratio });
  }
  return { candles: out.reverse(), splits: splits.reverse() };
}
