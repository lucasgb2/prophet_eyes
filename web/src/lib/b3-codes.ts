/**
 * Troca de código na B3 (EMBR3 virou EMBJ3; os FIIs terminados em 11B viraram 11). Os arquivos de cotação não dizem de qual código
 * um papel novo veio, e o ISIN também muda, então vale a continuidade do preço e do volume. Funções puras.
 */
import type { Kind } from './cotahist';

/** Um código na ponta da série: a estreia de um novo ou o último pregão de um antigo. `price`: abertura da estreia ou último fechamento. */
export type Edge = {
  symbol: string; kind: Kind; price: number;
  /** Média diária (R$) dos até 20 pregões dessa ponta. */
  financial: number;
  /** Não é a estreia nem o fim do código: ele voltou depois de meses fora, ou ainda vai voltar. */
  middle?: boolean;
};
export type Link = {
  symbol: string;
  /** Vazio: o código já tinha virado outro e voltou sem vir de nenhum. É de outra empresa, e nada antes de `since` é dela. */
  previous: string;
  /** Estreia do código novo, ou da vida nova de um que voltou (epoch s). */
  since: number;
};
/** Um trecho da série: o código e de quando até quando (sem incluir) ele valeu. */
export type Stretch = { symbol: string; from: number; until: number };

const sameRoot = (a: { symbol: string }, b: { symbol: string }) => a.symbol.slice(0, 4) === b.symbol.slice(0, 4);
/** Podem ser o mesmo papel: a mesma raiz (INBR32 e INBR34) ou, entre ações, a mesma classe (EMBR3 e EMBJ3). */
export const related = (a: { symbol: string; kind: Kind }, b: { symbol: string; kind: Kind }) =>
  a.symbol !== b.symbol && (sameRoot(a, b) || (a.kind === 'A' && b.kind === 'A' && a.symbol.slice(4) === b.symbol.slice(4)));

const MIDDLE_MIN = 1e6; // R$ por dia
/**
 * De qual código veio o papel que estreou. `ended`: os que negociaram pela última vez no pregão anterior. É o mesmo papel se ele abriu
 * a até 10% do último fechamento e com volume da mesma ordem; havendo mais de um, o de mesma raiz e, depois, o de preço mais perto.
 * Um código que some e volta só conta se for líquido (NATU3 foi NTCO3 de 2019 a 2025): os que quase não negociam somem e voltam sempre.
 * Conferido em 2012–2026 pelos nomes das empresas: 112 trocas achadas, todas certas.
 */
export function previousCode(next: Edge, ended: Edge[]): string | null {
  const far = (e: Edge) => Math.abs(next.price / e.price - 1);
  return ended.filter((e) => {
    const jump = next.price / e.price, volume = next.financial / Math.max(e.financial, 1);
    return related(e, next) && jump >= 0.9 && jump <= 1.1 && volume >= 0.1 && volume <= 10
      && (!(e.middle || next.middle) || Math.min(e.financial, next.financial) >= MIDDLE_MIN);
  }).sort((a, b) => Number(sameRoot(b, next)) - Number(sameRoot(a, next)) || far(a) - far(b))[0]?.symbol ?? null;
}

/** Todos os códigos do papel, do mais antigo ao atual, a partir de qualquer um deles. `links` em ordem de data. */
export function chainOf(symbol: string, links: Link[]): Stretch[] {
  /** Quando começou a vida do código que valia antes de `t`. */
  const start = (code: string, t: number) => links.filter((l) => l.symbol === code && l.since < t).at(-1)?.since ?? -Infinity;
  const out: Stretch[] = [{ symbol, from: start(symbol, Infinity), until: Infinity }];
  for (let l; (l = links.find((x) => x.symbol === out[0].symbol && x.since === out[0].from && x.previous));) out.unshift({ symbol: l.previous, from: start(l.previous, l.since), until: l.since });
  for (let l; (l = links.find((x) => x.previous === out[out.length - 1].symbol && x.since > out[out.length - 1].from));) {
    out[out.length - 1].until = l.since;
    out.push({ symbol: l.symbol, from: l.since, until: Infinity });
  }
  return out;
}
