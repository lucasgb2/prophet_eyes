'use client';
import { useState } from 'react';
import CondEditor, { CondOptions } from './CondEditor';
import NumInput from './NumInput';
import { Flow } from './Rules';
import type { Data } from './api';
import { count, GROUPS, groupOf } from './format';
import { COND_TYPES, EXIT_COND_TYPES, LIMITS, newCond, sameRules, validateStrategy, type Cond, type CondType, type Exit, type Strategy } from '@/lib/strategy';
import { CATALOG, templateOf } from '@/lib/strategy-catalog';
import type { StrategyRow } from '@/lib/strategy-store';

/** Rascunho em edição. `id` null: estratégia nova (`from`: a que serviu de base). `alerts`: avisos ligados, que desligam se a regra mudar. */
export type Draft = { id: number | null; from?: number; name: string; note: string; def: Strategy; alerts: number };
export const BLANK: Strategy = { steps: [{ conds: [{ t: 'above_ma', ma: 'ema', n: 21 }] }], window: 10, exit: { stopPct: 4, targetPct: 8, maxBars: null } };

/** Ponto de partida a partir de uma estratégia que já existe. */
export const copyOf = (s: StrategyRow) => ({ name: `${s.name} (minha)`.slice(0, 60), note: s.note ?? templateOf(s.template)?.idea ?? '', def: s.def });

const STOPS: Record<string, [label: string, exit: Partial<Exit>]> = {
  none: ['Sem stop loss', {}], pct: ['% abaixo da entrada', { stopPct: 4 }], setup: ['Na mínima da montagem', { stop: { t: 'setup' } }],
  low: ['Na mínima dos últimos candles', { stop: { t: 'low', n: 10 } }], atr: ['Vezes o ATR abaixo da entrada', { stop: { t: 'atr', n: 14, k: 2 } }],
};
const TARGETS: Record<string, [label: string, exit: Partial<Exit>]> = {
  none: ['Sem stop gain', {}], pct: ['% acima da entrada', { targetPct: 8 }], r: ['Vezes o risco (entrada até o stop)', { target: { t: 'r', k: 2 } }], high: ['Na máxima dos candles anteriores', { target: { t: 'high', n: 2 } }],
};

/** Criar ou mudar uma estratégia: quando comprar, quando vender e a prévia em frases ao lado. Nada muda até salvar. */
export default function Editor({ initial, data, busy, onSave, onCancel, onRestore }: { initial: Draft; data: Data; busy: boolean; onSave: (d: Draft, test: boolean) => void; onCancel: () => void; onRestore: (key: string) => void }) {
  const [d, setD] = useState(initial);
  const { def } = d, { exit } = def;
  const check = validateStrategy(def), changed = !sameRules(def, initial.def), dirty = changed || d.name !== initial.name || d.note !== initial.note;
  const edit = (fn: (s: Strategy) => Strategy) => setD((x) => ({ ...x, def: fn(x.def) }));
  const setConds = (k: number, fn: (c: Cond[]) => Cond[]) => edit((s) => ({ ...s, steps: s.steps.map((x, i) => (i === k ? { conds: fn(x.conds) } : x)) }));
  const setExit = (patch: Partial<Exit>) => edit((s) => ({ ...s, exit: { ...s.exit, ...patch } }));
  const stopKind = exit.stopPct != null ? 'pct' : exit.stop?.t ?? 'none', targetKind = exit.targetPct != null ? 'pct' : exit.target?.t ?? 'none';
  const inStep = (k: number) => (t: CondType) => t !== 'break_ref_high' || k > 0, inExit = (t: CondType) => EXIT_COND_TYPES.includes(t);
  const missing = CATALOG.filter((t) => !data.strategies.some((s) => s.template === t.key));
  const start = (id: number) => {
    if (!sameRules(def, data.strategies.find((x) => x.id === d.from)?.def ?? BLANK) && !confirm('Trocar o ponto de partida apaga as condições que você mudou aqui. Trocar?')) return;
    // nome e ideia que vieram da base anterior dão lugar aos da nova; os que a pessoa escreveu ficam
    const s = data.strategies.find((x) => x.id === id), was = data.strategies.find((x) => x.id === d.from), next = s ? copyOf(s) : { name: '', note: '', def: BLANK };
    setD((x) => ({ ...x, from: s?.id, def: next.def, name: !x.name || (was && x.name === copyOf(was).name) ? next.name : x.name, note: !x.note || (was && x.note === copyOf(was).note) ? next.note : x.note }));
  };
  const cancel = () => { if (!dirty || confirm('Sair sem salvar? O que você mudou é perdido.')) onCancel(); };
  const num = (label: string, value: number | null, set: (v: number) => void) => <NumInput label={label} value={value} width={56} onChange={(v) => v != null && set(v)} />;

  return (
    <div className="st-page">
      <div className="st-bar"><button className="link" onClick={cancel}>‹ Voltar sem salvar</button></div>
      <h2>{d.id == null ? 'Nova estratégia' : `Editar “${initial.name}”`}</h2>
      <div className="st-cols edit">
        <div className="st-page">
          <section>
            {d.id == null && (
              <label className="field">Começar de
                <select value={d.from ?? ''} onChange={(e) => start(Number(e.target.value))}>
                  <option value="">Do zero</option>
                  {(['classica', 'autoral', 'minha'] as const).map((g) => <optgroup key={g} label={GROUPS[g].many}>{data.strategies.filter((s) => groupOf(s) === g).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
                </select></label>)}
            <label className="field">Nome<input value={d.name} maxLength={60} placeholder="Ex.: Recuo na média de 21" onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
            <label className="field">A ideia (opcional)<textarea rows={2} value={d.note} maxLength={600} placeholder="Por que isso deveria dar dinheiro? Quem está do outro lado?" onChange={(e) => setD({ ...d, note: e.target.value })} /></label>
          </section>

          <section>
            <h4>Quando comprar</h4>
            {def.steps.map((st, k) => (
              <div className="stratstep" key={k}>
                <div className="row"><b>Passo {k + 1}</b><span className="muted">{k === 0 ? 'todas estas condições, no mesmo candle' : 'depois do passo anterior, ou no mesmo candle'}</span><span className="grow" />
                  {def.steps.length > 1 && <button onClick={() => edit((s) => ({ ...s, steps: s.steps.filter((_, i) => i !== k) }))}>Remover passo</button>}</div>
                {st.conds.map((c, ci) => (
                  <CondEditor key={ci} cond={c} allow={inStep(k)} onChange={(nc) => setConds(k, (list) => list.map((x, i) => (i === ci ? nc : x)))} onRemove={() => setConds(k, (list) => list.filter((_, i) => i !== ci))} />))}
                <select className="cond" aria-label={`Adicionar condição ao passo ${k + 1}`} value="" disabled={st.conds.length >= LIMITS.condsPerStep} onChange={(e) => { const t = e.target.value as CondType; if (COND_TYPES.includes(t)) setConds(k, (list) => [...list, newCond(t)]); }}>
                  <option value="">+ Condição</option><CondOptions allow={inStep(k)} /></select>
              </div>))}
            <div className="st-bar">
              <button disabled={def.steps.length >= LIMITS.steps} onClick={() => edit((s) => ({ ...s, steps: [...s.steps, { conds: [newCond('bullish')] }] }))}>+ Passo</button>
              {def.steps.length > 1 && <span className="muted">Do primeiro ao último passo, em até {num('Janela em candles', def.window, (window) => edit((s) => ({ ...s, window })))} candles</span>}
            </div>
            <p className="muted">O sinal vale no fechamento do candle do último passo, e a compra é na abertura do seguinte.</p>
          </section>

          <section>
            <h4>Quando vender</h4>
            <div className="stratstep exits">
              <div className="condrow"><b>Stop loss</b>
                <select aria-label="Tipo de stop loss" value={stopKind} onChange={(e) => setExit({ stopPct: null, stop: undefined, ...(e.target.value === 'none' ? { stopAt: undefined } : {}), ...STOPS[e.target.value][1] })}>{Object.entries(STOPS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
                {exit.stopPct != null && <>{num('Stop loss em %', exit.stopPct, (stopPct) => setExit({ stopPct }))}<span className="muted">%</span></>}
                {exit.stop?.t === 'low' && <>{num('Candles da mínima', exit.stop.n, (n) => setExit({ stop: { t: 'low', n } }))}<span className="muted">candles, com o do sinal</span></>}
                {exit.stop?.t === 'atr' && <>{num('Vezes o ATR', exit.stop.k, (k) => setExit({ stop: { ...(exit.stop as { t: 'atr'; n: number; k: number }), k } }))}<span className="muted">× o ATR</span>{num('Candles do ATR', exit.stop.n, (n) => setExit({ stop: { ...(exit.stop as { t: 'atr'; n: number; k: number }), n } }))}</>}
                {exit.stop?.t === 'setup' && <span className="muted">a menor mínima do passo 1 até o sinal</span>}
              </div>
              {stopKind !== 'none' && (
                <div className="condrow"><b>Se tocar</b>
                  <select aria-label="Quando vender depois de tocar no stop loss" value={exit.stopAt ?? 'touch'} onChange={(e) => setExit({ stopAt: e.target.value === 'close' ? 'close' : undefined })}>
                    <option value="touch">Vende na hora, no preço do stop</option><option value="close">Vende no fechamento do candle</option></select>
                  <span className="muted">{exit.stopAt ? 'Em um dia de pânico, o fechamento pode ficar bem abaixo do stop: a perda deixa de ter tamanho certo.' : 'No diário, esperar o fechamento rendeu em média 0,1 ponto a mais por operação nas doze prontas.'}</span>
                </div>)}
              <div className="condrow"><b>Stop gain</b>
                <select aria-label="Tipo de stop gain" value={targetKind} onChange={(e) => setExit({ targetPct: null, target: undefined, ...TARGETS[e.target.value][1] })}>{Object.entries(TARGETS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
                {exit.targetPct != null && <>{num('Stop gain em %', exit.targetPct, (targetPct) => setExit({ targetPct }))}<span className="muted">%</span></>}
                {exit.target?.t === 'r' && <>{num('Vezes o risco', exit.target.k, (k) => setExit({ target: { t: 'r', k } }))}<span className="muted">× o risco</span></>}
                {exit.target?.t === 'high' && <>{num('Candles da máxima', exit.target.n, (n) => setExit({ target: { t: 'high', n } }))}<span className="muted">candles anteriores; o alvo anda a cada candle</span></>}
              </div>
              <div className="condrow"><b>Prazo</b><span className="muted">vende depois de</span><NumInput label="Prazo em candles" nullable width={56} value={exit.maxBars} onChange={(maxBars) => setExit({ maxBars })} /><span className="muted">candles (vazio = sem prazo)</span></div>
              {(exit.when ?? []).map((c, i) => <CondEditor key={i} cond={c} selling allow={inExit} onChange={(nc) => setExit({ when: exit.when!.map((x, k) => (k === i ? nc : x)) })} onRemove={() => setExit({ when: exit.when!.filter((_, k) => k !== i) })} />)}
              <select className="cond" aria-label="Adicionar condição de venda" value="" disabled={(exit.when?.length ?? 0) >= LIMITS.when} onChange={(e) => { const t = e.target.value as CondType; if (inExit(t)) setExit({ when: [...(exit.when ?? []), newCond(t)] }); }}>
                <option value="">+ Vender se…</option><CondOptions allow={inExit} /></select>
            </div>
            <p className="muted">Vale a que acontecer primeiro; no mesmo candle, o stop loss vence. As condições de venda valem no fechamento e vendem na abertura seguinte.</p>
          </section>
        </div>

        <aside className="st-card st-preview">
          <h4>Como fica</h4>
          <Flow def={check.ok ? check.value : def} />
          {!check.ok && <p className="warn" role="alert">{check.error}</p>}
          {!d.name.trim() && <p className="warn">Falta o nome.</p>}
          {d.id != null && changed && d.alerts > 0 && <p className="warn">Salvar desliga {count(d.alerts, 'aviso', 'avisos')}: a regra nova precisa ser testada antes.</p>}
          <div className="row wrap">
            <button className="on" disabled={busy || !check.ok || !d.name.trim()} onClick={() => onSave(d, true)}>Salvar e testar</button>
            <button disabled={busy || !check.ok || !d.name.trim() || (d.id != null && !dirty)} onClick={() => onSave(d, false)}>Salvar</button>
            <button disabled={busy} onClick={cancel}>Cancelar</button>
          </div>
        </aside>
      </div>
      {d.id == null && missing.length > 0 && (
        <section>
          <h4>Prontas que você excluiu</h4>
          <div className="row wrap">{missing.map((t) => <button key={t.key} disabled={busy} title={t.idea} onClick={() => onRestore(t.key)}>Trazer de volta: {t.name}</button>)}</div>
        </section>)}
    </div>
  );
}
