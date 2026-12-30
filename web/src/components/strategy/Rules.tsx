'use client';
import { cap } from './format';
import { templateOf } from '@/lib/strategy-catalog';
import { describeCond, describeExit } from '@/lib/strategy-text';
import type { Strategy } from '@/lib/strategy';
import type { StrategyRow } from '@/lib/strategy-store';

/** Os passos em ordem, a compra e as saídas. Também é a prévia do editor. */
export function Flow({ def }: { def: Strategy }) {
  const n = def.steps.length;
  return (
    <ol className="st-flow">
      {def.steps.map((s, k) => (
        <li key={k}><span className="st-dot">{k + 1}</span>
          <div><b>{n === 1 ? 'Sinal' : k === 0 ? 'Começa quando' : k === n - 1 ? 'Dá o sinal quando' : 'Depois'}</b>
            <ul>{s.conds.map((c, i) => <li key={i}>{cap(describeCond(c, k + 1))}</li>)}</ul></div></li>))}
      <li><span className="st-dot buy">▲</span>
        <div><b>Compra</b><p>Na abertura do candle seguinte ao sinal{n > 1 && <span className="muted"> (os passos precisam caber em {def.window} {def.window === 1 ? 'candle' : 'candles'}, nessa ordem)</span>}</p></div></li>
      <li><span className="st-dot sell">▼</span>
        <div><b>Vende no que acontecer primeiro</b><ul>{describeExit(def).map((x) => <li key={x}>{cap(x)}</li>)}</ul></div></li>
    </ol>
  );
}

/** Definição da estratégia, só para ler: mudar é em outra tela, para nada mudar sem querer. */
export default function Rules({ s, onEdit, onDelete }: { s: StrategyRow; onEdit: (copy: boolean) => void; onDelete: () => void }) {
  const t = templateOf(s.template);
  return (
    <div className="st-cols even">
      <section><h4>Regras</h4><Flow def={s.def} /></section>
      <section>
        {t && <><h4>De onde vem</h4><p>{t.origin}</p></>}
        {t?.adapted && <><h4>O que muda em relação ao ensinado</h4><p>{t.adapted}</p></>}
        <div className="row wrap">
          {t ? <button onClick={() => onEdit(true)}>Editar uma cópia</button> : <><button onClick={() => onEdit(false)}>Editar</button><button onClick={() => onEdit(true)}>Duplicar</button></>}
          <button onClick={onDelete}>Excluir</button>
        </div>
        <p className="muted">{t ? 'As estratégias prontas não mudam, para o teste delas continuar valendo. Uma variação vira uma estratégia sua.' : 'Mudar qualquer regra exige testar de novo e desliga os avisos dela. Os robôs já ligados seguem com as regras de quando foram ligados.'}</p>
      </section>
    </div>
  );
}
