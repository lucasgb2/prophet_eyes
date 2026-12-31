'use client';
import SymbolInput from '../SymbolInput';
import { MARKET_IDS, MARKETS, type MarketId } from '@/lib/markets';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';
import type { Base } from './api';

/** Onde testar: as ações líquidas da B3, ou um papel e timeframe (todos: o teste não depende do plano da brapi). */
export default function BasePicker({ base, onChange }: { base: Base; onChange: (b: Base) => void }) {
  const pickMarket = (market: MarketId) => onChange({ ...base, market, symbol: MARKETS[market].defaultSymbol });
  return (
    <span className="st-base">
      <span className="seg" role="group" aria-label="Onde testar">
        <button className={base.mode === 'universe' ? 'on' : ''} aria-pressed={base.mode === 'universe'} title="As 50 ações mais negociadas de cada dia, no diário, com todo o histórico guardado: muito mais operações do que um papel só" onClick={() => onChange({ ...base, mode: 'universe' })}>Ações líquidas da B3 (diário)</button>
        <button className={base.mode === 'symbol' ? 'on' : ''} aria-pressed={base.mode === 'symbol'} title="Um papel e um timeframe, com todo o histórico que houver" onClick={() => onChange({ ...base, mode: 'symbol' })}>Um papel</button>
      </span>
      {base.mode === 'symbol' && (
        <>
          <select aria-label="Mercado" value={base.market} onChange={(e) => pickMarket(e.target.value as MarketId)}>{MARKET_IDS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}</select>
          <SymbolInput symbol={base.symbol} market={base.market} onSelect={(symbol) => onChange({ ...base, symbol })} />
          <select aria-label="Timeframe" value={base.timeframe} onChange={(e) => onChange({ ...base, timeframe: e.target.value as Timeframe })}>
            {TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}</select>
        </>)}
    </span>
  );
}
