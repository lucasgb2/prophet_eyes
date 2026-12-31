/** Carteira: as compras reais ainda abertas no diário. Funções puras. */
import { COST } from './suggest';
import { fmtPrice, splitPair, type MarketId } from './markets';

export const NEAR_PCT = 2; // a menos disso do stop loss, a tela destaca

export type Position = {
  id: number; market: MarketId; symbol: string; qty: number; entryPrice: number; entryTime: number;
  stopLoss: number | null; stopGain: number | null;
  /** null = sem cotação agora. */
  price: number | null;
};

export type Hit = 'loss' | 'gain';

export const currencyOf = (p: Pick<Position, 'market' | 'symbol'>) => {
  const q = p.market === 'b3' ? 'BRL' : splitPair(p.symbol).quote;
  return q === 'BRL' ? 'R$' : q;
};

export function hitOf(p: Pick<Position, 'price' | 'stopLoss' | 'stopGain'>): Hit | null {
  if (p.price == null) return null;
  if (p.stopLoss != null && p.price <= p.stopLoss) return 'loss';
  if (p.stopGain != null && p.price >= p.stopGain) return 'gain';
  return null;
}

/** Resultado da compra se sair a `exit`, já com o custo. */
export const resultAt = (p: Pick<Position, 'qty' | 'entryPrice'>, exit: number) => p.qty * (exit - p.entryPrice) - p.qty * p.entryPrice * COST;

/** Quanto o preço ainda pode cair até o stop loss, em % do preço atual (negativo = já passou). */
export const toStopPct = (p: Pick<Position, 'price' | 'stopLoss'>) => (p.price == null || p.stopLoss == null ? null : ((p.price - p.stopLoss) / p.price) * 100);

/** Saída suposta no stop: se o preço já está abaixo dele, vale o preço atual. */
export const stopExit = (p: Pick<Position, 'price' | 'stopLoss'>) => (p.stopLoss == null ? null : Math.min(p.stopLoss, p.price ?? p.stopLoss));

export type Totals = {
  currency: string; count: number; invested: number;
  /** Resultado agora, das posições com cotação. */
  open: number;
  /** Resultado se todos os stops loss forem executados (só posições com stop loss). */
  atStops: number;
  /** Quanto sai do patrimônio de agora até os stops. */
  fromNow: number;
  noStop: number; noStopValue: number; noPrice: number;
};

export function summarize(list: Position[]): Totals[] {
  const out = new Map<string, Totals>();
  for (const p of list) {
    const currency = currencyOf(p);
    const t = out.get(currency) ?? out.set(currency, { currency, count: 0, invested: 0, open: 0, atStops: 0, fromNow: 0, noStop: 0, noStopValue: 0, noPrice: 0 }).get(currency)!;
    t.count++; t.invested += p.qty * p.entryPrice;
    if (p.price == null) t.noPrice++; else t.open += resultAt(p, p.price);
    const exit = stopExit(p);
    if (exit == null) { t.noStop++; t.noStopValue += p.qty * (p.price ?? p.entryPrice); }
    else { t.atStops += resultAt(p, exit); t.fromNow += p.qty * Math.max(0, (p.price ?? p.entryPrice) - exit); }
  }
  return [...out.values()];
}

/** Um aviso por posição, tipo e nível, uma vez por dia enquanto o preço continuar além dele. */
export function hitKey(p: Position, hit: Hit, nowMs = Date.now()) {
  const day = new Date(nowMs - 3 * 3600_000).toISOString().slice(0, 10); // dia de Brasília
  return `stop|${p.id}|${hit}|${hit === 'loss' ? p.stopLoss : p.stopGain}|${day}`;
}

export function hitText(p: Position, hit: Hit): { title: string; body: string } {
  const px = (n: number) => fmtPrice(p.market, p.symbol, n);
  const pct = (p.price! / p.entryPrice - 1 - COST) * 100;
  return {
    title: hit === 'loss' ? `🛑 ${p.symbol}: stop loss atingido` : `🎯 ${p.symbol}: stop gain atingido`,
    body: `Preço ${px(p.price!)}, ${hit === 'loss' ? 'stop loss' : 'stop gain'} em ${px((hit === 'loss' ? p.stopLoss : p.stopGain)!)}.\nCompra a ${px(p.entryPrice)}: ${pct > 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}%.\nNenhuma ordem foi enviada: confira na corretora.`,
  };
}
