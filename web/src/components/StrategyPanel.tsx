'use client';
import { useCallback, useEffect, useState } from 'react';
import SymbolInput from './SymbolInput';
import CondEditor, { COND_LABEL } from './strategy/CondEditor';
import NumInput from './strategy/NumInput';
import StrategyResult, { VerdictBadge } from './strategy/StrategyResult';
import { COND_TYPES, describeStrategy, EXAMPLE_NAME, EXAMPLE_STRATEGY, LIMITS, newCond, validateStrategy, type CondType, type Strategy } from '@/lib/strategy';
import { MARKET_IDS, MARKETS, type MarketId } from '@/lib/markets';
import { TIMEFRAMES } from '@/lib/types';
import type { StrategyTest, Verdict } from '@/lib/strategy-test';
import type { AlertRow, StrategyRow } from '@/lib/strategy-store';

type Data = { strategies: StrategyRow[]; variations: number; telegram: boolean; max: number };
type Shown = { result: StrategyTest; current: boolean; variations?: number };
type Draft = { name: string; def: Strategy };
type Target = { market: MarketId; symbol: string; timeframe: string };

const j = (url: string, method = 'GET', body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
const dmy = (t: number) => new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/');
const norm = (d: Strategy) => { const v = validateStrategy(d); return JSON.stringify(v.ok ? v.value : d); };
const BLANK: Strategy = { steps: [{ conds: [{ t: 'above_ma', ma: 'ema', n: 21 }] }], window: 10, exit: { stopPct: 4, targetPct: 8, maxBars: null } };

/** Aba Estratégias: monta o sinal em passos, testa no histórico (com BOVA11 e preços embaralhados) e só então liga o aviso no Telegram. */
export default function StrategyPanel({ initial }: { initial: Target }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [target, setTarget] = useState<Target>(initial);
  const [mode, setMode] = useState<'symbol' | 'universe'>('symbol');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const load = useCallback(async (select?: number | null) => {
    const r = await j('/api/strategies').catch(() => null);
    const body = await r?.json().catch(() => null);
    if (!r?.ok) { setError(body?.error ?? 'não foi possível ler as estratégias'); return; }
    setError(null); setData(body);
    if (select !== undefined) setSelId(select);
    else setSelId((cur) => (cur != null && body.strategies.some((s: StrategyRow) => s.id === cur) ? cur : body.strategies[0]?.id ?? null));
  }, []);
  useEffect(() => { load(); }, [load]);

  const saved = data?.strategies.find((s) => s.id === selId) ?? null;
  useEffect(() => { setDraft(saved ? { name: saved.name, def: saved.def } : null); setShown(null); setMsg(null); /* só ao trocar de estratégia */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selId]);

  const check = draft ? validateStrategy(draft.def) : null;
  const dirty = !!saved && !!draft && (draft.name !== saved.name || norm(draft.def) !== JSON.stringify(saved.def));
  const note = (text: string, isError = false) => setMsg({ text, error: isError });
  const edit = (fn: (d: Strategy) => Strategy) => setDraft((d) => (d ? { ...d, def: fn(d.def) } : d));

  const create = async (name: string, def: Strategy) => {
    setBusy('new'); setMsg(null);
    const r = await j('/api/strategies', 'POST', { name, def }).catch(() => null);
    const body = await r?.json().catch(() => null);
    setBusy(null);
    if (!r?.ok) { note(body?.error ?? 'não foi possível criar', true); return; }
    await load(body.id);
  };

  const save = async (): Promise<boolean> => {
    if (!saved || !draft || !check?.ok) return false;
    setBusy('save');
    const r = await j('/api/strategies', 'PUT', { id: saved.id, name: draft.name, def: check.value }).catch(() => null);
    const body = await r?.json().catch(() => null);
    setBusy(null);
    if (!r?.ok) { note(body?.error ?? 'não foi possível salvar', true); return false; }
    note(body.alertsOff ? `Salvo. ${body.alertsOff} aviso(s) foram desligados: a estratégia mudou, teste de novo para religar.` : 'Salvo.');
    setShown(null);
    await load(saved.id);
    setDraft({ name: draft.name, def: check.value });
    return true;
  };

  const remove = async () => {
    if (!saved || !confirm(`Excluir a estratégia “${saved.name}”?\n\nOs avisos dela são apagados. O registro dos testes continua guardado.`)) return;
    await j(`/api/strategies?id=${saved.id}`, 'DELETE');
    await load(null);
    await load();
  };

  const test = async () => {
    if (!saved || !check?.ok) return;
    if (dirty && !(await save())) return;
    setBusy('test'); setShown(null);
    if (!dirty) setMsg(null);
    const r = await j('/api/strategies/test', 'POST', { id: saved.id, mode, ...target }).catch(() => null);
    const body = await r?.json().catch(() => null);
    setBusy(null);
    if (!r?.ok) { note(body?.error ?? 'o teste falhou', true); return; }
    setShown({ result: body.result, current: true, variations: body.variations });
    await load(saved.id);
  };

  const openTest = async (id: number) => {
    const r = await j(`/api/strategies/test?id=${id}`).catch(() => null);
    const body = await r?.json().catch(() => null);
    if (r?.ok) setShown({ result: body.result, current: body.current });
    else note(body?.error ?? 'não foi possível abrir o teste', true);
  };

  const alertCall = async (method: 'POST' | 'PATCH', payload: Record<string, unknown>) => {
    let r = await j('/api/strategies/alerts', method, payload).catch(() => null);
    let body = await r?.json().catch(() => null);
    if (r?.status === 409 && body?.needsConfirm) {
      if (!confirm(`${body.error}\n\nO aviso só informa: nenhuma ordem é enviada.`)) return;
      r = await j('/api/strategies/alerts', method, { ...payload, force: true }).catch(() => null);
      body = await r?.json().catch(() => null);
    }
    if (!r?.ok) { note(body?.error ?? 'não foi possível alterar o aviso', true); return; }
    setMsg(null);
    await load(saved?.id ?? null);
  };
  const addAlert = () => saved && alertCall('POST', { strategyId: saved.id, ...target });
  const toggleAlert = (a: AlertRow) => alertCall('PATCH', { id: a.id, active: !a.active });
  const removeAlert = async (a: AlertRow) => { await j(`/api/strategies/alerts?id=${a.id}`, 'DELETE'); await load(saved?.id ?? null); };

  if (error) return <p className="warn" role="alert">{error}</p>;
  if (!data) return <p className="muted">Carregando…</p>;

  const authorizing = saved?.tests.find((t) => t.current && t.timeframe === target.timeframe);
  const exitNum = (k: 'stopPct' | 'targetPct' | 'maxBars', label: string) => (
    <label className="field">{label}
      <NumInput label={label} nullable width={100} value={draft!.def.exit[k]} onChange={(v) => edit((d) => ({ ...d, exit: { ...d.exit, [k]: v } }))} /></label>);

  return (
    <div className="stack strat">
      <p className="muted">Combine indicadores e situações em <b>passos</b> para formar um sinal de compra, teste no histórico (comparando com o BOVA11 e com preços embaralhados) e só então ligue o aviso no Telegram.
        <b> Nunca envia ordens.</b> Os critérios do teste foram fixados antes do primeiro uso: <code>estudo/estrategia/criterios.md</code>.</p>

      <section>
        <div className="row wrap">
          <select aria-label="Estratégia" value={selId ?? ''} onChange={(e) => setSelId(Number(e.target.value))} disabled={!data.strategies.length}>
            {!data.strategies.length && <option value="">Nenhuma estratégia ainda</option>}
            {data.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button disabled={!!busy} onClick={() => create(`Estratégia ${data.strategies.length + 1}`, BLANK)}>Nova</button>
          <button disabled={!!busy} title="A regra de compra descrita nos critérios: recuo na EMA 21, IFR virando perto de 45, rompimento com volume" onClick={() => create(EXAMPLE_NAME, EXAMPLE_STRATEGY)}>Modelo: recuo na EMA 21</button>
          <button disabled={!!busy || !saved} onClick={() => saved && create(`${saved.name} (cópia)`.slice(0, 60), saved.def)}>Duplicar</button>
          <button disabled={!!busy || !saved} onClick={remove}>Excluir</button>
          <span className="grow" />
          <span className="muted" title="Cada definição diferente testada conta, aprovada ou não">Variações já testadas: <b>{data.variations}</b></span>
        </div>
        {msg && <p className={msg.error ? 'warn' : 'muted'} role={msg.error ? 'alert' : 'status'}>{msg.text}</p>}
      </section>

      {draft && saved && (
        <>
          <section>
            <div className="row wrap">
              <label className="field grow">Nome<input value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <button disabled={!dirty || !check?.ok || !!busy} onClick={save}>{busy === 'save' ? 'Salvando…' : dirty ? 'Salvar' : 'Salvo'}</button>
            </div>
            {check && !check.ok && <p className="warn" role="alert">{check.error}</p>}
            {check?.ok && <ol className="describe">{describeStrategy(check.value).map((l, i) => <li key={i}>{l}</li>)}</ol>}
          </section>

          <section>
            <h4>Passos</h4>
            {draft.def.steps.map((st, k) => (
              <div className="stratstep" key={k}>
                <div className="row"><b>Passo {k + 1}</b><span className="muted">{k === 0 ? 'começa o sinal' : 'só vale depois do passo anterior'}</span><span className="grow" />
                  {draft.def.steps.length > 1 && <button onClick={() => edit((d) => ({ ...d, steps: d.steps.filter((_, i) => i !== k) }))}>Remover passo</button>}</div>
                {st.conds.map((c, ci) => (
                  <CondEditor key={ci} cond={c} allowRef={k > 0}
                    onChange={(nc) => edit((d) => ({ ...d, steps: d.steps.map((s, i) => (i === k ? { conds: s.conds.map((x, xi) => (xi === ci ? nc : x)) } : s)) }))}
                    onRemove={() => edit((d) => ({ ...d, steps: d.steps.map((s, i) => (i === k ? { conds: s.conds.filter((_, xi) => xi !== ci) } : s)) }))} />))}
                <select aria-label={`Adicionar condição ao passo ${k + 1}`} value="" disabled={st.conds.length >= LIMITS.condsPerStep}
                  onChange={(e) => { const t = e.target.value as CondType; if (t) edit((d) => ({ ...d, steps: d.steps.map((s, i) => (i === k ? { conds: [...s.conds, newCond(t)] } : s)) })); }}>
                  <option value="">+ condição neste passo…</option>
                  {COND_TYPES.filter((t) => t !== 'break_ref_high' || k > 0).map((t) => <option key={t} value={t}>{COND_LABEL[t]}</option>)}
                </select>
              </div>))}
            <button disabled={draft.def.steps.length >= LIMITS.steps} onClick={() => edit((d) => ({ ...d, steps: [...d.steps, { conds: [newCond('bullish')] }] }))}>+ Passo</button>
            <div className="robotform" style={{ marginTop: 10 }}>
              <label className="field">Janela: candles do 1º ao último passo
                <NumInput label="Janela em candles" width={100} value={draft.def.window} onChange={(v) => v != null && edit((d) => ({ ...d, window: v }))} /></label>
              {exitNum('stopPct', 'Stop loss %')}{exitNum('targetPct', 'Stop gain %')}{exitNum('maxBars', 'Prazo (candles)')}
            </div>
            <p className="muted">Passos de condições que podem cair no mesmo candle; “rompe a máxima do candle do passo anterior” precisa de um candle depois. O sinal vale no fechamento; a compra é na abertura seguinte. Deixe em branco a saída que não quiser (pelo menos uma).</p>
          </section>

          <section>
            <h4>Testar no histórico</h4>
            <div className="robotform">
              <label className="field">Mercado<select value={target.market} onChange={(e) => { const m = e.target.value as MarketId; setTarget({ ...target, market: m, symbol: MARKETS[m].defaultSymbol }); }}>
                {MARKET_IDS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}</select></label>
              <div className="field">Papel<SymbolInput symbol={target.symbol} market={target.market} onSelect={(s) => setTarget({ ...target, symbol: s })} /></div>
              <label className="field">Timeframe<select value={target.timeframe} onChange={(e) => setTarget({ ...target, timeframe: e.target.value })}>{TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}</select></label>
            </div>
            <div className="row wrap" style={{ alignItems: 'center' }}>
              <span className="seg" role="group" aria-label="Onde testar">
                <button className={mode === 'symbol' ? 'on' : ''} onClick={() => setMode('symbol')} title="Só o papel e o timeframe escolhidos">Neste papel</button>
                <button className={mode === 'universe' ? 'on' : ''} onClick={() => setMode('universe')} title="As 50 ações mais negociadas de cada dia, no diário, desde nov/2021: muito mais operações">Ações líquidas da B3 (diário)</button>
              </span>
              <button disabled={!check?.ok || !!busy} onClick={test}>{busy === 'test' ? 'Testando…' : 'Testar no histórico'}</button>
              {busy === 'test' && <span className="muted">pode levar alguns segundos</span>}
            </div>
            {saved.tests.length > 0 && (
              <details>
                <summary>Testes desta estratégia ({saved.tests.length})</summary>
                <table><thead><tr><th>Data</th><th>Onde</th><th>Operações</th><th>Média líquida</th><th>Resultado</th><th /></tr></thead>
                  <tbody>{saved.tests.map((t) => (
                    <tr key={t.id}><td>{dmy(t.testedAt)}</td><td>{t.mode === 'universe' ? 'Ações líquidas, 1d' : `${t.symbol} ${t.timeframe}`}{!t.current && <span className="muted"> (versão antiga)</span>}</td>
                      <td>{t.n}</td><td>{t.meanPct == null ? '—' : `${t.meanPct > 0 ? '+' : ''}${t.meanPct.toFixed(2).replace('.', ',')}%`}</td><td><VerdictBadge v={t.verdict as Verdict} /></td>
                      <td><button onClick={() => openTest(t.id)}>Ver</button></td></tr>))}
                  </tbody></table>
              </details>)}
            {shown && <StrategyResult r={shown.result} variations={shown.variations} current={shown.current} />}
          </section>

          <section>
            <h4>Aviso no Telegram</h4>
            <p className="muted">Quando a estratégia der sinal no último candle fechado do papel, o Prophet manda uma mensagem. <b>Só avisa: nenhuma ordem é enviada.</b> O aviso só liga depois de um teste da definição atual no mesmo timeframe, e mudar qualquer número da estratégia desliga os avisos dela.</p>
            {!data.telegram && <p className="warn" role="alert">Cadastre o seu chat do Telegram no painel Notificações (barra da direita) para receber os avisos.</p>}
            {saved.alerts.length > 0 && (
              <table><thead><tr><th>Papel</th><th>Timeframe</th><th>Estado</th><th /></tr></thead>
                <tbody>{saved.alerts.map((a) => (
                  <tr key={a.id}><td>{a.symbol}</td><td>{a.timeframe}</td>
                    <td><button className={a.active ? 'on' : ''} aria-pressed={a.active} onClick={() => toggleAlert(a)}>{a.active ? 'Ligado' : 'Desligado'}</button></td>
                    <td><button onClick={() => removeAlert(a)}>Excluir</button></td></tr>))}
                </tbody></table>)}
            <div className="row wrap" style={{ alignItems: 'center' }}>
              <span>{target.symbol} · {target.timeframe}:</span>
              {authorizing
                ? <span><VerdictBadge v={authorizing.verdict as Verdict} /> <span className="muted">testada em {dmy(authorizing.testedAt)} ({authorizing.mode === 'universe' ? 'ações líquidas' : authorizing.symbol})</span></span>
                : <span className="muted">ainda não testada com esta definição neste timeframe</span>}
              <button disabled={!authorizing || !!busy || dirty} title={dirty ? 'Salve a estratégia primeiro' : undefined} onClick={addAlert}>Ligar aviso para {target.symbol}</button>
            </div>
          </section>
        </>)}
      {!draft && <p className="muted">Crie uma estratégia com “Nova” ou comece pelo modelo.</p>}
    </div>
  );
}
