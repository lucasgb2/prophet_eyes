/** Robô de teste: opera sozinho os sinais de um indicador ou de uma estratégia, sem dinheiro. Funções puras. */
import { entryLevels, type ExitPlan } from './backtest';
import { above, atLeast, INDICATORS, type IndicatorId } from './indicators';
import { PERIOD_S } from './next-candle';
import type { Strategy } from './strategy';
import { COST } from './suggest';
import type { Candle, Timeframe } from './types';
import type { MarketId } from './markets';

export type RobotConfig = {
  capital: number; stopPct: number | null; gainPct: number | null;
  /** Menor passo de quantidade (1 ação na B3, 0,00001 em cripto). */
  step: number;
  /** Derrapagem por ponta, em %: compra um pouco acima e vende um pouco abaixo do preço de referência. */
  slipPct?: number;
  /** Custo de ida e volta, em %. Sem ele, o dos robôs de indicador. */
  costPct?: number;
};

export type RobotTrade = {
  entryTime: number; entryPrice: number; qty: number;
  exitTime: number; exitPrice: number; reason: string; money: number; pct: number;
};

/** Stop, alvo (em preço) e candles comprado só existem nos robôs de estratégia. */
export type RobotPosition = { entryTime: number; entryPrice: number; qty: number; stop?: number | null; target?: number | null; bars?: number;
  /** Candle em formação que já tocou no stop de uma estratégia que só vende no fechamento: o aviso sai uma vez. */
  touched?: number };

export type RobotState = {
  cash: number;
  position: RobotPosition | null;
  /** Sinal de um candle já fechado: executa na abertura do próximo. 'time': venda pelo prazo da estratégia. */
  pending: 'buy' | 'sell' | 'time' | null;
  /** Último candle fechado já processado. */
  lastClosed: number;
  /** Abertura do primeiro candle depois da criação: base do "comprar e segurar". */
  firstPrice: number | null;
  lastPrice: number | null;
  trades: RobotTrade[];
  peak: number; maxDrawdownPct: number;
  /** [candle, patrimônio do robô, patrimônio comprando e segurando] */
  curve: [number, number, number][];
};

export type RobotEvent = { type: 'buy'; price: number; qty: number; stop?: number | null; target?: number | null } | { type: 'sell'; trade: RobotTrade }
  /** Tocou no stop, e a venda fica para o fechamento deste candle. */
  | { type: 'touch'; stop: number };

export type Robot = {
  id: number; market: MarketId; env: 'production' | 'testnet'; symbol: string; timeframe: Timeframe;
  /** O que ele segue: um indicador, ou uma estratégia. A estratégia é a cópia do dia em que ele foi ligado: editar ou excluir a original não muda o robô. */
  indicator: IndicatorId | null; strategyId: number | null; strategyName: string | null; strategy: Strategy | null;
  capital: number; stopPct: number | null; gainPct: number | null; status: 'running' | 'stopped';
  state: RobotState; createdAt: number; stoppedAt: number | null;
};

export const MAX_TRADES = 500;
/** Robôs por usuário, contando os parados que ainda não foram excluídos. */
export const MAX_ROBOTS = 50;
const MAX_CURVE = 500;

export const robotLabel = (r: Pick<Robot, 'indicator' | 'strategyName'>) => r.strategyName ?? (r.indicator ? INDICATORS[r.indicator]?.label ?? r.indicator : '—');

export const initialState = (capital: number, lastClosed: number): RobotState =>
  ({ cash: capital, position: null, pending: null, lastClosed, firstPrice: null, lastPrice: null, trades: [], peak: capital, maxDrawdownPct: 0, curve: [] });

const CHECK_MARGIN_S = 90; // folga para o provedor publicar o candle que acabou de fechar
/**
 * Hora de o robô da B3 consultar a brapi de novo? Uma vez por candle, logo depois da virada (a cota é limitada).
 * Do diário para cima, uma vez por hora, para a execução na abertura e o stop não esperarem um dia inteiro.
 */
export function checkDue(lastRunS: number | undefined, tf: Timeframe, nowS: number): boolean {
  if (lastRunS == null) return true;
  const every = Math.min(PERIOD_S[tf], 3600), slot = (t: number) => Math.floor((t - CHECK_MARGIN_S) / every);
  return slot(nowS) > slot(lastRunS);
}

export const equity = (s: RobotState) => s.cash + (s.position && s.lastPrice != null ? s.position.qty * s.lastPrice : 0);
export const holdValue = (s: RobotState, capital: number) => (s.firstPrice && s.lastPrice != null ? capital * (s.lastPrice / s.firstPrice - COST) : capital);

function sell(s: RobotState, time: number, price: number, reason: string, cost: number): RobotTrade {
  const { entryTime, entryPrice, qty } = s.position!, p = { entryTime, entryPrice, qty };
  // custo de ida e volta cobrado na saída sobre o valor de entrada (mesma conta do diário)
  const fee = p.qty * p.entryPrice * cost;
  const money = p.qty * (price - p.entryPrice) - fee;
  const trade = { ...p, exitTime: time, exitPrice: price, reason, money, pct: (price / p.entryPrice - 1 - cost) * 100 };
  s.cash += p.qty * price - fee;
  s.position = null;
  s.trades = [...s.trades, trade].slice(-MAX_TRADES);
  return trade;
}

/**
 * Processa os candles posteriores ao último fechado. `closed` = quantos candles do início já fecharam: só eles dão
 * sinal. A ordem sai na abertura do candle seguinte; stop loss é conferido antes do stop gain, e tocar no stop gain não basta: o
 * preço tem de passar dele (a ordem espera na fila). Chamar de novo com o
 * mesmo candle em formação não repete nada. Todo o saldo entra em cada compra.
 * `plan`: robô de estratégia. As saídas (stop, alvo, prazo e venda por condição) vêm dele, com as mesmas regras do teste no
 * histórico, e as de `cfg` não contam; de `sig` só valem as compras. Se ela vende no fechamento do candle que tocou no stop,
 * o toque no candle em formação só avisa: a venda sai quando ele fecha.
 */
export function advance(prev: RobotState, candles: Candle[], closed: number, sig: number[], cfg: RobotConfig, plan?: ExitPlan): { state: RobotState; events: RobotEvent[] } {
  const s: RobotState = { ...prev, curve: [...prev.curve] };
  const events: RobotEvent[] = [];
  const slip = (cfg.slipPct ?? 0) / 100, cost = cfg.costPct != null ? cfg.costPct / 100 : COST;
  const out = (time: number, price: number, reason: string) => events.push({ type: 'sell', trade: sell(s, time, price * (1 - slip), reason, cost) });
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.time <= s.lastClosed) continue;
    s.firstPrice ??= c.open;
    s.lastPrice = c.close;
    if (s.pending === 'buy' && !s.position) {
      const price = c.open * (1 + slip), levels = plan ? entryLevels(plan, i, price) : {};
      const qty = Number((Math.floor(s.cash / (price * (1 + cost)) / cfg.step + 1e-9) * cfg.step).toFixed(8));
      if (qty > 0 && levels) {
        s.position = { entryTime: c.time, entryPrice: price, qty, ...levels, ...(plan ? { bars: 0 } : {}) };
        s.cash -= qty * price;
        events.push({ type: 'buy', price, qty, ...levels });
      }
    } else if (s.pending && s.pending !== 'buy' && s.position) out(c.time, c.open, s.pending === 'time' ? 'prazo' : 'sinal de venda');
    s.pending = null;

    if (s.position) {
      const { entryPrice } = s.position;
      const stop = plan ? s.position.stop ?? null : cfg.stopPct ? entryPrice * (1 - cfg.stopPct / 100) : null;
      const gain = plan ? s.position.target ?? plan.targetAt(i) : cfg.gainPct ? entryPrice * (1 + cfg.gainPct / 100) : null;
      if (stop != null && atLeast(stop, c.low)) {
        if (!plan?.stopAtClose) out(c.time, Math.min(c.open, stop), 'stop loss');
        else if (i < closed) out(c.time, c.close, 'stop loss, no fechamento');
        else if (s.position.touched !== c.time) { s.position = { ...s.position, touched: c.time }; events.push({ type: 'touch', stop }); }
      }
      else if (gain != null && above(c.high, gain)) out(c.time, Math.max(c.open, gain), 'stop gain');
    }

    if (i >= closed) break;
    if (s.position && plan) {
      const bars = (s.position.bars ?? 0) + 1;
      s.position = { ...s.position, bars };
      if (plan.sell[i]) s.pending = 'sell';
      else if (plan.maxBars !== null && bars >= plan.maxBars) s.pending = 'time';
    } else if (sig[i] > 0 && !s.position) s.pending = 'buy';
    else if (sig[i] < 0 && s.position) s.pending = 'sell';
    s.lastClosed = c.time;
    const eq = equity(s);
    s.peak = Math.max(s.peak, eq);
    s.maxDrawdownPct = Math.max(s.maxDrawdownPct, (1 - eq / s.peak) * 100);
    s.curve.push([c.time, eq, holdValue(s, cfg.capital)]);
    if (s.curve.length > MAX_CURVE) s.curve.shift();
  }
  return { state: s, events };
}

/** Parar: vende o que estiver comprado pelo último preço conhecido. */
export function stopRobot(prev: RobotState, time: number, costPct = COST * 100): RobotState {
  const s: RobotState = { ...prev, pending: null };
  if (s.position && s.lastPrice != null) sell(s, time, s.lastPrice, 'robô parado', costPct / 100);
  return s;
}
