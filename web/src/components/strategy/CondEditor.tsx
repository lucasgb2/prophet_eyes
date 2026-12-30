'use client';
import NumInput from './NumInput';
import { INDICATORS, INDICATOR_IDS, type IndicatorId } from '@/lib/indicators';
import { COND_TYPES, newCond, type Cond, type CondType, type MaKind } from '@/lib/strategy';

export const COND_LABEL: Record<CondType, string> = {
  above_ma: 'Fechamento acima da média', below_ma: 'Fechamento abaixo da média', touch_ma: 'Tocou na média',
  rsi_turn_up: 'IFR vira para cima', rsi_range: 'IFR entre', rsi_cross_up: 'IFR cruza um nível para cima',
  volume_above: 'Volume acima da média', bullish: 'Candle de alta', break_high: 'Rompe a máxima dos candles anteriores',
  break_ref_high: 'Rompe a máxima do candle do passo anterior', indicator: 'Sinal de compra de um indicador do app',
};

const L = ({ children }: { children: string }) => <span className="muted">{children}</span>;

/** Uma condição de um passo: o tipo e os números que ela pede. */
export default function CondEditor({ cond, allowRef, onChange, onRemove }: { cond: Cond; allowRef: boolean; onChange: (c: Cond) => void; onRemove: () => void }) {
  const set = (patch: Partial<Cond>) => onChange({ ...cond, ...patch } as Cond);
  const ma = (c: Extract<Cond, { ma: MaKind }>) => (
    <select aria-label="Tipo de média" value={c.ma} onChange={(e) => set({ ma: e.target.value as MaKind })}>
      <option value="ema">EMA</option><option value="sma">Média simples</option></select>);
  return (
    <div className="condrow">
      <select aria-label="Tipo de condição" value={cond.t} onChange={(e) => onChange(newCond(e.target.value as CondType))}>
        {COND_TYPES.filter((t) => t !== 'break_ref_high' || allowRef || cond.t === 'break_ref_high').map((t) => <option key={t} value={t}>{COND_LABEL[t]}</option>)}
      </select>
      {(cond.t === 'above_ma' || cond.t === 'below_ma') && <>{ma(cond)}<NumInput label="Candles da média" value={cond.n} onChange={(v) => v != null && set({ n: v })} /></>}
      {cond.t === 'touch_ma' && <>{ma(cond)}<NumInput label="Candles da média" value={cond.n} onChange={(v) => v != null && set({ n: v })} /><L>±</L><NumInput label="Tolerância em %" value={cond.tolPct} width={52} onChange={(v) => v != null && set({ tolPct: v })} /><L>%</L></>}
      {(cond.t === 'rsi_turn_up' || cond.t === 'rsi_range') && <>
        <L>IFR</L><NumInput label="Período do IFR" value={cond.n} width={48} onChange={(v) => v != null && set({ n: v })} />
        <L>{cond.t === 'rsi_turn_up' ? 'ponto mais baixo de' : 'de'}</L><NumInput label="IFR de" value={cond.from} width={52} onChange={(v) => v != null && set({ from: v })} />
        <L>até</L><NumInput label="IFR até" value={cond.to} width={52} onChange={(v) => v != null && set({ to: v })} /></>}
      {cond.t === 'rsi_cross_up' && <><L>IFR</L><NumInput label="Período do IFR" value={cond.n} width={48} onChange={(v) => v != null && set({ n: v })} /><L>cruza</L><NumInput label="Nível" value={cond.level} width={52} onChange={(v) => v != null && set({ level: v })} /></>}
      {cond.t === 'volume_above' && <><L>mais de</L><NumInput label="Vezes a média" value={cond.mult} width={52} onChange={(v) => v != null && set({ mult: v })} /><L>× a média dos</L><NumInput label="Candles da média de volume" value={cond.n} width={52} onChange={(v) => v != null && set({ n: v })} /><L>candles anteriores</L></>}
      {cond.t === 'break_high' && <><L>dos</L><NumInput label="Candles anteriores" value={cond.n} width={52} onChange={(v) => v != null && set({ n: v })} /><L>candles anteriores</L></>}
      {cond.t === 'indicator' && (
        <select aria-label="Indicador" value={cond.id} onChange={(e) => set({ id: e.target.value as IndicatorId })}>
          {INDICATOR_IDS.map((id) => <option key={id} value={id}>{INDICATORS[id].label}</option>)}</select>)}
      <span className="grow" />
      <button className="tabx" aria-label="Remover condição" title="Remover condição" onClick={onRemove}>×</button>
    </div>
  );
}
