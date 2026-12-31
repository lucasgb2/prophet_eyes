'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Detail, { type Tab } from './strategy/Detail';
import Editor, { BLANK, copyOf, type Draft } from './strategy/Editor';
import Library from './strategy/Library';
import { call, type Base, type Blocked, type Data, type Queue } from './strategy/api';
import type { MarketId } from '@/lib/markets';
import type { StrategyRow } from '@/lib/strategy-store';
import type { Timeframe } from '@/lib/types';

type Screen = { at: 'library' } | { at: 'strategy'; id: number; tab: Tab } | { at: 'editor'; draft: Draft; back: Screen };
const LIBRARY: Screen = { at: 'library' };

/**
 * Aba Estratégias. Três telas, uma para cada pergunta: a biblioteca (qual vai melhor?), a página da estratégia (por que
 * esse resultado, o que ela é, onde está em uso) e o editor (como ela deve ser). Nada aqui envia ordens.
 */
export default function StrategyPanel({ initial, active, blocked, open }: {
  /** Papel e timeframe de partida para comparar em um papel só. */
  initial: { market: MarketId; symbol: string; timeframe: string };
  /** A aba está à vista: relê, porque robôs podem ter mudado em outra tela. */
  active: boolean; blocked: Blocked;
  /** Pedido de fora para abrir uma estratégia (`n` muda a cada pedido). */
  open: { id: number; n: number } | null;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [screen, setScreen] = useState<Screen>(LIBRARY);
  const [base, setBase] = useState<Base>({ mode: 'universe', market: initial.market, symbol: initial.symbol, timeframe: initial.timeframe as Timeframe });
  const [queue, setQueue] = useState<Queue | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);

  const load = useCallback(async () => { const r = await call('/api/strategies'); if (r.ok) { setData(r.body); setError(''); } else setError(r.error); }, []);
  useEffect(() => { if (active) load(); }, [active, load]);
  useEffect(() => { if (open) setScreen({ at: 'strategy', id: open.id, tab: 'performance' }); }, [open]);

  const say = (text: string, isError = false) => setNote(text ? { text, error: isError } : null);
  const go = (s: Screen) => { setNote(null); setScreen(s); };

  /** Testa uma por vez e devolve o número do último teste. */
  const test = async (ids: number[], b: Base): Promise<number | null> => {
    if (queue) return null;
    stop.current = false; setNote(null);
    let last: number | null = null;
    const failed: string[] = [];
    for (let done = 0; done < ids.length && !stop.current; done++) {
      setQueue({ ids, done, base: b });
      const r = await call('/api/strategies/test', 'POST', { id: ids[done], ...b });
      if (r.ok) last = r.body.testId; else failed.push(`${data?.strategies.find((s) => s.id === ids[done])?.name}: ${r.error}`);
      await load();
    }
    setQueue(null);
    if (failed.length) say(failed.join(' · '), true);
    return last;
  };

  const save = async (d: Draft, thenTest: boolean) => {
    setBusy(true);
    const r = await call('/api/strategies', d.id == null ? 'POST' : 'PUT', { id: d.id ?? undefined, name: d.name, note: d.note, def: d.def });
    setBusy(false);
    if (!r.ok) { say(r.error, true); return; }
    const id: number = d.id ?? r.body.id;
    await load();
    go({ at: 'strategy', id, tab: thenTest ? 'performance' : 'rules' });
    if (thenTest) await test([id], base);
    if (r.body.alertsOff) say(`Salvo. ${r.body.alertsOff} aviso(s) desligados: a regra mudou, e eles só voltam depois de um teste dela.`);
  };
  const restore = async (key: string) => {
    const r = await call('/api/strategies', 'POST', { template: key });
    if (!r.ok) { say(r.error, true); return; }
    await load();
    go({ at: 'strategy', id: r.body.id, tab: 'rules' });
  };
  const edit = (s: StrategyRow, copy: boolean) => go({
    at: 'editor', back: screen,
    draft: copy ? { id: null, from: s.id, ...copyOf(s), alerts: 0 } : { id: s.id, name: s.name, note: s.note ?? '', def: s.def, alerts: s.alerts.filter((a) => a.active).length },
  });
  const remove = async (s: StrategyRow) => {
    if (!confirm(`Excluir a estratégia “${s.name}”?\n\nOs avisos dela são apagados. Os robôs continuam, com a cópia das regras, e o registro dos testes fica guardado.${s.template ? ' Dá para trazer de volta em “Nova estratégia”.' : ''}`)) return;
    const r = await call(`/api/strategies?id=${s.id}`, 'DELETE');
    if (!r.ok) { say(r.error, true); return; }
    go(LIBRARY);
    await load();
  };

  const current = screen.at === 'strategy' ? data?.strategies.find((s) => s.id === screen.id) : undefined;
  return (
    <div className="strat">
      {error && <p className="warn" role="alert">{error}</p>}
      {note && <p className={note.error ? 'warn' : 'st-note'} role={note.error ? 'alert' : 'status'}>{note.text}</p>}
      {!data ? !error && <p className="muted">Carregando…</p>
        : screen.at === 'editor' ? <Editor initial={screen.draft} data={data} busy={busy} onSave={save} onCancel={() => go(screen.back)} onRestore={restore} />
          : current && screen.at === 'strategy' ? (
            <Detail s={current} data={data} tab={screen.tab} onTab={(tab) => go({ ...screen, tab })} base={base} blocked={blocked} queue={queue} onTest={(b) => test([current.id], b)}
              onOpen={(id) => go({ at: 'strategy', id, tab: screen.tab })} onBack={() => go(LIBRARY)} onEdit={(copy) => edit(current, copy)} onDelete={() => remove(current)} reload={load} say={say} />)
            : <Library data={data} base={base} onBase={setBase} queue={queue} onTest={(ids) => test(ids, base)} onStop={() => { stop.current = true; }}
                onOpen={(id, tab) => go({ at: 'strategy', id, tab: tab ?? 'performance' })} onNew={() => go({ at: 'editor', back: LIBRARY, draft: { id: null, name: '', note: '', def: BLANK, alerts: 0 } })} />}
      <p className="muted st-foot">Uma estratégia é uma hipótese com regras exatas. Aqui ela é testada no passado, acompanhada daqui para a frente por robôs que operam de mentira e, se você quiser, avisada no Telegram. <b>Nunca envia ordens.</b></p>
    </div>
  );
}
