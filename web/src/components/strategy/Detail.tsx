'use client';
import Performance from './Performance';
import Rules from './Rules';
import Usage from './Usage';
import { baseLabel, testOn, mainTest, type Base, type Blocked, type Data, type Queue } from './api';
import { groupOf, GROUPS, VerdictBadge } from './format';
import { templateOf } from '@/lib/strategy-catalog';
import type { StrategyRow } from '@/lib/strategy-store';

export type Tab = 'performance' | 'rules' | 'use';

/** Página de uma estratégia: o que ela fez, o que ela é e onde está sendo usada. */
export default function Detail({ s, data, tab, onTab, base, blocked, queue, onTest, onOpen, onBack, onEdit, onDelete, reload, say }: {
  s: StrategyRow; data: Data; tab: Tab; onTab: (t: Tab) => void; base: Base; blocked: Blocked; queue: Queue | null;
  onTest: (b: Base) => Promise<number | null>; onOpen: (id: number) => void; onBack: () => void; onEdit: (copy: boolean) => void; onDelete: () => void;
  reload: () => Promise<void>; say: (text: string, error?: boolean) => void;
}) {
  const t = templateOf(s.template), group = GROUPS[groupOf(s)], test = testOn(s, base) ?? mainTest(s);
  const uses = s.robots.running + s.alerts.filter((a) => a.active).length, idea = t?.idea ?? s.note;
  const TABS: [Tab, string][] = [['performance', 'Desempenho'], ['rules', 'Regras'], ['use', `Robôs e avisos${uses ? ` (${uses})` : ''}`]];
  return (
    <>
      <div className="st-bar">
        <button className="link" onClick={onBack}>‹ Todas as estratégias</button>
        <span className="grow" />
        <label className="muted">Ir para{' '}
          <select value={s.id} onChange={(e) => onOpen(Number(e.target.value))}>{(['classica', 'autoral', 'minha'] as const).map((g) => (
            <optgroup key={g} label={GROUPS[g].many}>{data.strategies.filter((x) => groupOf(x) === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>))}</select></label>
      </div>
      <header>
        <h2>{s.name} <VerdictBadge v={test?.verdict ?? null} />{test && <small className="muted">{baseLabel(test)}</small>}</h2>
        <p className="muted"><span title={group.hint}>{group.one}</span>{t && ` · ${t.family}`}{idea && ` · ${idea}`}</p>
      </header>
      <div className="st-tabs" role="tablist">{TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => onTab(id)}>{label}</button>)}</div>
      {tab === 'performance' ? <Performance key={s.id} s={s} base={base} span={data.span} queue={queue} onTest={onTest} />
        : tab === 'rules' ? <Rules s={s} onEdit={onEdit} onDelete={onDelete} />
          : <Usage key={s.id} s={s} data={data} blocked={blocked} reload={reload} say={say} />}
    </>
  );
}
