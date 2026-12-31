'use client';
import { useCallback, useEffect, useState } from 'react';
import { fmtPrice } from '@/lib/markets';
import { parseNum } from '@/lib/risk';
import { currencyOf, hitOf, NEAR_PCT, resultAt, summarize, toStopPct, type Position, type Totals } from '@/lib/portfolio';
import { RealForm } from './JournalPanel';
import type { ToolCtx } from './registry';

const color = (n: number) => (n >= 0 ? '#26a69a' : '#ef5350');
const money = (n: number, cur: string) => (cur === 'R$' ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : `${n.toLocaleString('pt-BR', { maximumFractionDigits: cur === 'BTC' ? 8 : 2 })} ${cur}`);
const signed = (n: number, cur: string) => `${n > 0 ? '+' : ''}${money(n, cur)}`;
const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2).replace('.', ',')}%`;
const asInput = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));

const send = async (method: string, body: unknown) => {
  const r = await fetch('/api/journal', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  return r?.ok ? '' : ((await r?.json().catch(() => null))?.error ?? 'não foi possível salvar');
};

export default function PortfolioPanel({ ctx }: { ctx: ToolCtx }) {
  const [list, setList] = useState<Position[] | null>(null);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState('');

  const load = useCallback(async () => {
    const r = await fetch('/api/portfolio').catch(() => null);
    if (r?.ok) setList(await r.json());
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (typeof Notification !== 'undefined') setPermission(Notification.permission); }, []);

  const act = async (method: string, body: unknown) => {
    const err = await send(method, body);
    setError(err);
    if (!err) { await load(); ctx.onPortfolioChange?.(); }
    return !err;
  };

  return (
    <div className="stack">
      <p className="muted">As suas compras reais ainda abertas no diário. O app confere o preço a cada minuto e avisa quando bater no stop loss ou no stop gain. <b>É um aviso, não uma ordem:</b> para sair sozinho, deixe o stop cadastrado na corretora.</p>
      {permission === 'default' && <button onClick={async () => setPermission(await Notification.requestPermission())}>Permitir avisos no navegador</button>}
      {error && <p className="warn" role="alert">{error}</p>}
      {list == null ? <span className="muted">Carregando…</span> : !list.length ? <p>Nenhuma posição aberta. Registre abaixo uma compra que você fez.</p> : (
        <>
          {summarize(list).map((t) => <Summary key={t.currency} t={t} />)}
          <section>
            <h4>Posições</h4>
            <table>
              <thead><tr><th>Papel</th><th>Quantidade</th><th>Compra</th><th>Agora</th><th>Resultado</th><th>Stop loss</th><th>Stop gain</th><th>Até o stop</th><th /></tr></thead>
              <tbody>{list.map((p) => <Row key={`${p.id}|${p.stopLoss}|${p.stopGain}`} p={p} act={act} onOpen={p.market === 'b3' ? ctx.onOpen : undefined} />)}</tbody>
            </table>
          </section>
        </>
      )}
      <RealForm pickSymbol ctx={ctx} onSave={(body) => act('POST', body)} />
      <p className="muted">Resultados descontam 0,1% de custo e não incluem impostos. O stop pode ser executado pior que o preço marcado, se o papel abrir abaixo dele. A cotação da B3 vem do Yahoo e pode atrasar alguns minutos.</p>
    </div>
  );
}

function Summary({ t }: { t: Totals }) {
  const key = `prophet_risk_${t.currency}`; // o mesmo capital da calculadora de risco
  const [capital, setCapital] = useState('');
  useEffect(() => { try { setCapital(JSON.parse(localStorage.getItem(key) ?? '{}').capital ?? ''); } catch {} }, [key]);
  const save = (v: string) => {
    setCapital(v);
    try { localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), capital: v })); } catch {}
  };
  const cap = parseNum(capital);
  const share = (n: number) => (cap > 0 ? <span className="muted"> ({pct((n / cap) * 100)} do capital)</span> : null);
  return (
    <section aria-label={`Resumo em ${t.currency}`}>
      <h4>Resumo em {t.currency}</h4>
      <div className="stats">
        <div className="stat"><span className="muted">Investido ({t.count} {t.count === 1 ? 'posição' : 'posições'})</span><b>{money(t.invested, t.currency)}</b></div>
        <div className="stat"><span className="muted">Resultado agora</span><b style={{ color: color(t.open) }}>{signed(t.open, t.currency)}</b>{share(t.open)}</div>
        <div className="stat"><span className="muted">Se todos os stops baterem</span><b style={{ color: color(t.atStops) }}>{signed(t.atStops, t.currency)}</b>{share(t.atStops)}</div>
        <div className="stat"><span className="muted">Queda daqui até os stops</span><b>{money(t.fromNow, t.currency)}</b>{cap > 0 && <span className="muted"> ({((t.fromNow / cap) * 100).toFixed(2).replace('.', ',')}% do capital)</span>}</div>
      </div>
      <label className="muted">Seu capital ({t.currency}), para ver em % <input inputMode="decimal" value={capital} placeholder="ex.: 10000" onChange={(e) => save(e.target.value)} style={{ width: 120 }} /></label>
      {!!t.noStop && <p className="warn">{t.noStop} {t.noStop === 1 ? 'posição está' : 'posições estão'} sem stop loss ({money(t.noStopValue, t.currency)}): não entram nos dois últimos números e não têm perda máxima.</p>}
      {!!t.noPrice && <p className="warn">Sem cotação agora para {t.noPrice} {t.noPrice === 1 ? 'posição' : 'posições'}.</p>}
    </section>
  );
}

function Row({ p, act, onOpen }: { p: Position; act: (method: string, body: unknown) => Promise<boolean>; onOpen?: (symbol: string) => void }) {
  const [loss, setLoss] = useState(asInput(p.stopLoss));
  const [gain, setGain] = useState(asInput(p.stopGain));
  const [exit, setExit] = useState<string | null>(null);
  const cur = currencyOf(p), px = (n: number) => fmtPrice(p.market, p.symbol, n);
  const hit = hitOf(p), far = toStopPct(p);
  const changed = loss !== asInput(p.stopLoss) || gain !== asInput(p.stopGain);
  const num = (v: string) => (v.trim() ? parseNum(v) : null);
  return (
    <tr className={hit === 'loss' ? 'hitloss' : ''}>
      <td>{onOpen ? <button className="link" onClick={() => onOpen(p.symbol)}>{p.symbol}</button> : p.symbol}</td>
      <td>{p.qty.toLocaleString('pt-BR', { maximumFractionDigits: 8 })}</td>
      <td>{px(p.entryPrice)}</td>
      <td>{p.price == null ? '—' : px(p.price)}</td>
      <td>{p.price == null ? '—' : <span style={{ color: color(resultAt(p, p.price)) }}>{signed(resultAt(p, p.price), cur)}<br />{pct((p.price / p.entryPrice - 1 - 0.001) * 100)}</span>}</td>
      <td><input className="stopin" inputMode="decimal" aria-label={`Stop loss de ${p.symbol}`} value={loss} onChange={(e) => setLoss(e.target.value)} /></td>
      <td><input className="stopin" inputMode="decimal" aria-label={`Stop gain de ${p.symbol}`} value={gain} onChange={(e) => setGain(e.target.value)} /></td>
      <td>
        {hit === 'loss' ? <b style={{ color: '#ef5350' }}>Stop loss atingido</b>
          : hit === 'gain' ? <b style={{ color: '#26a69a' }}>Stop gain atingido</b>
          : far == null ? <span className="warn">sem stop</span>
          : <span style={far <= NEAR_PCT ? { color: '#d29922' } : undefined}>{far.toFixed(1).replace('.', ',')}%{far <= NEAR_PCT && ' (perto)'}</span>}
      </td>
      <td>
        {changed ? <button className="on" onClick={() => act('PATCH', { id: p.id, stopLoss: num(loss), stopGain: num(gain) })}>Salvar stops</button>
          : exit == null ? <button onClick={() => setExit('')}>Vendi</button>
          : (
            <span className="row">
              <input className="stopin" inputMode="decimal" autoFocus aria-label={`Preço de venda de ${p.symbol}`} placeholder="preço" value={exit} onChange={(e) => setExit(e.target.value)} />
              <button disabled={!(parseNum(exit) > 0)} onClick={() => act('PATCH', { id: p.id, exitPrice: parseNum(exit) })}>OK</button>
              <button aria-label="Cancelar venda" onClick={() => setExit(null)}>×</button>
            </span>)}
      </td>
    </tr>
  );
}
