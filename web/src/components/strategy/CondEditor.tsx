'use client';
import { Fragment } from 'react';
import NumInput from './NumInput';
import { INDICATORS, INDICATOR_IDS, type IndicatorId } from '@/lib/indicators';
import { newCond, type Cond, type CondType, type MaKind, type Op } from '@/lib/strategy';

const LABEL: Record<CondType, string> = {
  above_ma: 'Fechou acima da média', below_ma: 'Fechou abaixo da média', touch_ma: 'Tocou na média', ma_rising: 'Média subindo',
  ma_turn_up: 'Média virou para cima', ma_turn_down: 'Média virou para baixo', ma_cross_up: 'Média rápida cruzou a lenta para cima', ma_cross_down: 'Média rápida cruzou a lenta para baixo',
  rsi_turn_up: 'IFR virou para cima', rsi_range: 'IFR entre', rsi_cross_up: 'IFR cruzou um nível para cima',
  volume_above: 'Volume acima da média', volume_dry: 'Volume secando',
  bullish: 'Candle de alta', change: 'Variação do candle', close_pos: 'Fechou no alto da faixa do candle', lower_closes: 'Fechamentos seguidos em queda',
  break_high: 'Rompeu a máxima dos candles anteriores', break_low: 'Perdeu a mínima dos candles anteriores', false_break: 'Falso rompimento de fundo', break_ref_high: 'Rompeu a máxima do candle do passo anterior',
  atr_ratio: 'Volatilidade apertada (ATR)', market_change: 'Variação do BOVA11 no dia', indicator: 'Sinal de um indicador do app',
};
const GROUPS: [string, CondType[]][] = [
  ['Médias', ['above_ma', 'below_ma', 'touch_ma', 'ma_rising', 'ma_turn_up', 'ma_turn_down', 'ma_cross_up', 'ma_cross_down']],
  ['IFR', ['rsi_turn_up', 'rsi_range', 'rsi_cross_up']],
  ['Volume', ['volume_above', 'volume_dry']],
  ['Preço', ['bullish', 'change', 'close_pos', 'lower_closes', 'break_high', 'break_low', 'false_break', 'break_ref_high']],
  ['Volatilidade, mercado e indicadores', ['atr_ratio', 'market_change', 'indicator']],
];

/** Campos de cada condição, na ordem em que a frase é lida: texto solto, número [chave, nome], ou uma lista. */
type Part = string | [key: string, label: string] | { pick: 'ma' | 'op' | 'id' };
const MA: Part = { pick: 'ma' }, OP: Part = { pick: 'op' }, N: Part = ['n', 'Candles da média'], IFR: Part[] = ['IFR', ['n', 'Período do IFR']];
const PARTS: Record<CondType, Part[]> = {
  above_ma: [MA, N], below_ma: [MA, N], ma_turn_up: [MA, N], ma_turn_down: [MA, N],
  touch_ma: [MA, N, 'com folga de', ['tolPct', 'Tolerância em %'], '%'],
  ma_rising: [MA, N, 'acima do valor de', ['k', 'Candles antes'], 'candles antes'],
  ma_cross_up: [MA, ['n', 'Candles da média rápida'], 'cruzou a de', ['slow', 'Candles da média lenta']],
  ma_cross_down: [MA, ['n', 'Candles da média rápida'], 'cruzou a de', ['slow', 'Candles da média lenta']],
  rsi_turn_up: [...IFR, 'com o ponto mais baixo de', ['from', 'IFR de'], 'até', ['to', 'IFR até']],
  rsi_range: [...IFR, 'de', ['from', 'IFR de'], 'até', ['to', 'IFR até']],
  rsi_cross_up: [...IFR, 'cruzou', ['level', 'Nível do IFR']],
  volume_above: ['mais de', ['mult', 'Vezes a média'], '× a média dos', ['n', 'Candles da média de volume'], 'candles anteriores'],
  volume_dry: ['média dos últimos', ['n', 'Últimos candles'], 'menor que', ['mult', 'Vezes a média anterior'], '× a dos', ['base', 'Candles anteriores'], 'anteriores'],
  bullish: ['fechou acima da abertura'],
  change: [OP, ['pct', 'Variação em %'], '%'], market_change: [OP, ['pct', 'Variação em %'], '%'],
  close_pos: ['pelo menos a', ['min', 'Posição na faixa em %'], '% da faixa (100% = na máxima)'],
  lower_closes: [['n', 'Quedas seguidas'], 'fechamentos'],
  break_high: ['dos', ['n', 'Candles anteriores'], 'candles anteriores'], break_low: ['dos', ['n', 'Candles anteriores'], 'candles anteriores'],
  false_break: ['furou a mínima dos', ['n', 'Candles anteriores'], 'anteriores e fechou acima dela'],
  break_ref_high: [],
  atr_ratio: ['ATR', ['n', 'Candles do ATR rápido'], 'até', ['max', 'Vezes o ATR lento'], '× o ATR', ['slow', 'Candles do ATR lento']],
  indicator: [{ pick: 'id' }],
};

/** Lista de condições, separada por assunto. */
export function CondOptions({ allow }: { allow: (t: CondType) => boolean }) {
  return <>{GROUPS.map(([g, list]) => { const ok = list.filter(allow); return ok.length ? <optgroup key={g} label={g}>{ok.map((t) => <option key={t} value={t}>{LABEL[t]}</option>)}</optgroup> : null; })}</>;
}

/** Uma condição: o tipo e os números que ela pede. */
export default function CondEditor({ cond, allow, selling = false, onChange, onRemove }: { cond: Cond; allow: (t: CondType) => boolean; selling?: boolean; onChange: (c: Cond) => void; onRemove: () => void }) {
  const get = cond as unknown as Record<string, unknown>;
  const set = (key: string, v: unknown) => onChange({ ...cond, [key]: v } as Cond);
  const part = (p: Part) => {
    if (typeof p === 'string') return <span className="muted">{p}</span>;
    if (Array.isArray(p)) return <NumInput label={p[1]} value={get[p[0]] as number} width={56} onChange={(v) => v != null && set(p[0], v)} />;
    if (p.pick === 'ma') return <select aria-label="Tipo de média" value={get.ma as MaKind} onChange={(e) => set('ma', e.target.value)}><option value="ema">EMA</option><option value="sma">Média simples</option></select>;
    if (p.pick === 'op') return <select aria-label="Pelo menos ou no máximo" value={get.op as Op} onChange={(e) => set('op', e.target.value)}><option value="min">pelo menos</option><option value="max">no máximo</option></select>;
    return <select aria-label="Indicador" value={get.id as IndicatorId} onChange={(e) => set('id', e.target.value)}>{INDICATOR_IDS.map((id) => <option key={id} value={id}>{selling ? 'venda' : 'compra'}: {INDICATORS[id].label}</option>)}</select>;
  };
  return (
    <div className="condrow">
      {selling && <b>Ou se</b>}
      <select className="cond" aria-label="Condição" value={cond.t} onChange={(e) => onChange(newCond(e.target.value as CondType))}><CondOptions allow={(t) => t === cond.t || allow(t)} /></select>
      {PARTS[cond.t].map((p, i) => <Fragment key={`${cond.t}${i}`}>{part(p)}</Fragment>)}
      <span className="grow" />
      <button className="tabx" aria-label="Remover condição" title="Remover condição" onClick={onRemove}>×</button>
    </div>
  );
}
