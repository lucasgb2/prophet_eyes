'use client';
import { useCallback, useEffect, useState } from 'react';
import SymbolInput from '../SymbolInput';
import Modal from '../Modal';
import RobotChart from './RobotChart';
import { useBinanceEnv } from '../useBinanceEnv';
import { baseLabel, call, mainTest, testOn, testScore } from '../strategy/api';
import { num, Val, VerdictBadge } from '../strategy/format';
import type { Suggestion } from '@/lib/suggest';
import { availableOn, INDICATORS, INDICATOR_IDS, type IndicatorId } from '@/lib/indicators';
import { equity, holdValue, MAX_ROBOTS, robotLabel, type Robot } from '@/lib/robot';
import { unfit } from '@/lib/strategy';
import type { StrategyRow } from '@/lib/strategy-store';
import { describeExit, summaryLine } from '@/lib/strategy-text';
import { parseNum } from '@/lib/risk';
import { fmtPrice, MARKET_IDS, MARKETS, splitPair, type MarketId } from '@/lib/markets';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';
import type { ToolCtx } from './registry';

const color = (n: number) => (n >= 0 ? '#26a69a' : '#ef5350');
const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2).replace('.', ',')}%`;
const currencyOf = (r: Robot) => (r.market === 'b3' ? 'R$' : splitPair(r.symbol).quote);
const money = (n: number, cur: string) => (cur === 'R$' ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : `${n.toLocaleString('pt-BR', { maximumFractionDigits: cur === 'BTC' ? 8 : 2 })} ${cur}`);
const when = (t: number, tf: string) => new Date(t * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit', ...(['1d', '1wk', '1mo'].includes(tf) ? {} : { hour: '2-digit', minute: '2-digit' }) });
const gainOf = (r: Robot) => (equity(r.state) / r.capital - 1) * 100;
const holdOf = (r: Robot) => (holdValue(r.state, r.capital) / r.capital - 1) * 100;
const profitOf = (r: Robot) => equity(r.state) - r.capital;
// com sinal, e sem “-R$ 0,00” de resto de arredondamento
const signedMoney = (n: number, cur: string) => (Math.abs(n) < 0.005 ? money(0, cur) : `${n > 0 ? '+' : ''}${money(n, cur)}`);
const SMALL_SAMPLE = 30; // compras no histórico abaixo disto: o número diz pouco

function Curve({ points }: { points: [number, number, number][] }) {
  if (points.length < 2) return <p className="muted">O gráfico aparece depois de dois candles fechados.</p>;
  const W = 700, H = 130, all = points.flatMap((p) => [p[1], p[2]]), lo = Math.min(...all), hi = Math.max(...all);
  const path = (k: 1 | 2) => points.map((p, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * W).toFixed(1)},${(H - 4 - ((p[k] - lo) / (hi - lo || 1)) * (H - 8)).toFixed(1)}`).join('');
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Patrimônio do robô comparado com comprar e segurar">
        <path d={path(2)} fill="none" stroke="#6e7681" strokeWidth="1.4" />
        <path d={path(1)} fill="none" stroke="#2f81f7" strokeWidth="2" />
      </svg>
      <div className="muted"><span style={{ color: '#2f81f7' }}>■</span> robô · <span>■</span> comprar e segurar</div>
    </>
  );
}

function Detail({ r }: { r: Robot }) {
  const s = r.state, cur = currencyOf(r), px = (n: number) => fmtPrice(r.market, r.symbol, n);
  const wins = s.trades.filter((t) => t.money > 0).length;
  const stat = (title: string, value: React.ReactNode) => <div className="stat"><span className="muted">{title}</span><b>{value}</b></div>;
  return (
    <section aria-label={`Detalhes de ${r.symbol}`}>
      <h4>{r.symbol} · {r.timeframe} · {robotLabel(r)}</h4>
      <p className="muted">Começou em {when(r.createdAt, '1m')} com {money(r.capital, cur)}. {r.strategy ? `Sai por: ${describeExit(r.strategy).join('; ')}.` : `Stop loss ${r.stopPct ? `${r.stopPct}%` : '—'} · Stop gain ${r.gainPct ? `${r.gainPct}%` : '—'}`}{r.stoppedAt ? ` · parado em ${when(r.stoppedAt, '1m')}` : ''}</p>
      <div className="stats">
        {stat('Saldo atual', money(equity(s), cur))}
        {stat('Ganho ou perda', <span style={{ color: color(profitOf(r)) }}>{signedMoney(profitOf(r), cur)}</span>)}
        {stat('Robô', <span style={{ color: color(gainOf(r)) }}>{pct(gainOf(r))}</span>)}
        {stat('Comprar e segurar', <span style={{ color: color(holdOf(r)) }}>{pct(holdOf(r))}</span>)}
        {stat('Maior queda', `-${s.maxDrawdownPct.toFixed(2).replace('.', ',')}%`)}
        {stat('Operações', s.trades.length)}
        {stat('Acerto', s.trades.length ? `${((wins / s.trades.length) * 100).toFixed(0)}%` : '—')}
      </div>
      <p>
        {s.position ? <>Comprado desde {when(s.position.entryTime, r.timeframe)}: {s.position.qty.toLocaleString('pt-BR', { maximumFractionDigits: 8 })} a {px(s.position.entryPrice)}{s.lastPrice != null && <> · agora <span style={{ color: color(s.lastPrice - s.position.entryPrice) }}>{pct((s.lastPrice / s.position.entryPrice - 1) * 100)}</span></>}{s.position.stop != null && ` · stop loss em ${px(s.position.stop)}`}{s.position.target != null && ` · stop gain em ${px(s.position.target)}`}.</>
          : r.status === 'running' ? 'Fora do mercado, esperando um sinal de compra.' : 'Encerrado, sem posição.'}
        {s.pending && <b> Sinal de {s.pending === 'buy' ? 'compra' : 'venda'}: executa na abertura do próximo candle.</b>}
      </p>
      <Curve points={s.curve} />
      {!!s.trades.length && (
        <table><thead><tr><th>Entrada</th><th>Preço</th><th>Saída</th><th>Preço</th><th>Qtde</th><th>Resultado</th><th>Motivo</th></tr></thead>
          <tbody>{[...s.trades].reverse().map((t) => (
            <tr key={`${t.entryTime}-${t.exitTime}`}>
              <td>{when(t.entryTime, r.timeframe)}</td><td>{px(t.entryPrice)}</td><td>{when(t.exitTime, r.timeframe)}</td><td>{px(t.exitPrice)}</td>
              <td>{t.qty.toLocaleString('pt-BR', { maximumFractionDigits: 8 })}</td>
              <td style={{ color: color(t.money) }}>{money(t.money, cur)} ({pct(t.pct)})</td><td className="muted">{t.reason}</td>
            </tr>))}</tbody>
        </table>)}
    </section>
  );
}

export default function RobotPanel({ ctx }: { ctx: ToolCtx }) {
  const [list, setList] = useState<Robot[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [charted, setCharted] = useState<Robot | null>(null); // robô com o gráfico aberto
  // a aba atual só preenche o formulário na abertura: daí em diante a escolha é feita aqui
  const [market, setMarket] = useState<MarketId>(ctx.market);
  const [symbol, setSymbol] = useState(ctx.symbol);
  const [chosen, setChosen] = useState(ctx.timeframe as Timeframe);
  const [binEnv, , envReady] = useBinanceEnv();
  const env = market === 'binance' ? binEnv : 'production';
  const allowed = TIMEFRAMES.filter((t) => !ctx.blocked?.(t, { market, symbol }));
  const timeframe = allowed.includes(chosen) ? chosen : allowed[0]; // trocar de papel pode tirar o escolhido
  // nada vem marcado, a não ser o indicador do cartão em que se clicou “Acompanhar”
  const [picked, setPicked] = useState<IndicatorId[]>(ctx.preset ? [ctx.preset.indicator] : []);
  const [follow, setFollow] = useState<'indicator' | 'strategy'>('indicator'); // o que o robô novo segue
  const [strategies, setStrategies] = useState<StrategyRow[] | null>(null);
  const [pickedS, setPickedS] = useState<number[]>([]);
  const [rank, setRank] = useState<{ key: string; list: Suggestion[]; error?: string } | null>(null);
  const [capital, setCapital] = useState('10000');
  const [stop, setStop] = useState('');
  const [gain, setGain] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);

  const key = `${market}|${env}|${symbol}|${timeframe}`;
  useEffect(() => {
    if (follow !== 'indicator' || (market === 'binance' && !envReady)) return;
    let stale = false;
    (async () => {
      const r = await fetch(`/api/suggest?market=${market}&env=${env}&symbol=${symbol}&tf=${timeframe}`).catch(() => null);
      const body = await r?.json().catch(() => null);
      if (!stale) setRank(r?.ok ? { key, list: body } : { key, list: [], error: body?.error ?? 'não foi possível calcular' });
    })();
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, envReady, follow]);
  useEffect(() => {
    if (follow === 'strategy') call('/api/strategies').then((r) => (r.ok ? setStrategies(r.body.strategies) : setError(r.error)));
  }, [follow]);
  const ranked = rank?.key === key ? rank : null;
  const available = INDICATOR_IDS.filter((id) => availableOn(id, timeframe));
  // os do ranking na ordem dele; depois os sem sinais suficientes
  const rows = [
    ...(ranked?.list ?? []).filter((s) => available.includes(s.id as IndicatorId)).map((s) => ({ id: s.id as IndicatorId, s: s as Suggestion | null })),
    ...available.filter((id) => !ranked?.list.some((s) => s.id === id)).map((id) => ({ id, s: null })),
  ];
  const chosenIds = picked.filter((id) => available.includes(id));
  const pick = (id: IndicatorId) => { setNote(''); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
  const chosenS = (strategies ?? []).filter((s) => pickedS.includes(s.id) && !unfit(s.def, market, timeframe));
  /** Como cada estratégia foi neste papel ou, na falta de teste nele, no principal; as melhores primeiro. */
  const rowsS = (strategies ?? []).map((x) => ({ x, no: unfit(x.def, market, timeframe), t: testOn(x, { mode: 'symbol', market, symbol, timeframe }) ?? mainTest(x) }))
    .sort((a, b) => Number(!!a.no) - Number(!!b.no) || (testScore(b.t) ?? -1) - (testScore(a.t) ?? -1) || a.x.id - b.x.id);
  const pickS = (id: number) => { setNote(''); setPickedS((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
  const changeSymbol = (s: string, m: MarketId = market) => { setMarket(m); setSymbol(s); setPicked([]); setPickedS([]); setError(''); setNote(''); };

  const load = useCallback(async () => {
    const r = await fetch('/api/robots').catch(() => null);
    if (r?.ok) setList(await r.json());
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  const send = async (url: string, method: string, body?: unknown) => {
    setError('');
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    if (!r?.ok) setError((await r?.json().catch(() => null))?.error ?? 'não foi possível salvar');
    await load();
    return !!r?.ok;
  };
  // um robô para cada marcado; a estratégia traz as próprias saídas
  const jobs = follow === 'strategy'
    ? chosenS.map((x) => ({ name: x.name, body: { strategyId: x.id }, done: () => setPickedS((p) => p.filter((y) => y !== x.id)) }))
    : chosenIds.map((id) => ({ name: INDICATORS[id].label, body: { indicator: id, stopPct: stop.trim() ? parseNum(stop) : null, gainPct: gain.trim() ? parseNum(gain) : null }, done: () => setPicked((p) => p.filter((y) => y !== id)) }));
  const create = async () => {
    setCreating(true); setNote(''); setError('');
    let done = 0, failed = '';
    for (const job of jobs) {
      const r = await call('/api/robots', 'POST', { market, env, symbol, timeframe, capital: parseNum(capital), ...job.body });
      if (!r.ok) { failed = `${job.name}: ${r.error}`; break; }
      done++; job.done();
    }
    setError(failed);
    if (done) setNote(`${done} ${done === 1 ? 'robô ligado' : 'robôs ligados'} em ${symbol} · ${timeframe}.`);
    await load();
    setCreating(false);
  };
  // o limite é conferido antes, para não criar só uma parte dos marcados
  const free = list == null ? null : Math.max(0, MAX_ROBOTS - list.length);
  const over = free == null ? 0 : Math.max(0, jobs.length - free);
  const current = list?.find((r) => r.id === selected) ?? list?.[0];

  return (
    <div className="stack">
      <p className="muted">O robô compra e vende sozinho, <b>de mentira</b>, quando o indicador ou a estratégia dá sinal: sempre na abertura do candle seguinte e com todo o saldo. <b>Nenhuma ordem é enviada.</b> Ele roda mesmo com o app fechado e avisa pelo Telegram, se o seu chat estiver cadastrado.</p>
      <section>
        <h4>Novo robô</h4>
        <div className="robotform">
          <label className="field">Mercado<select value={market} onChange={(e) => { const m = e.target.value as MarketId; changeSymbol(MARKETS[m].defaultSymbol, m); }}>{MARKET_IDS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}</select></label>
          <div className="field">Papel<SymbolInput symbol={symbol} market={market} env={env} onSelect={(s) => changeSymbol(s)} /></div>
          <label className="field">Timeframe<select value={timeframe} onChange={(e) => { setNote(''); setChosen(e.target.value as Timeframe); }}>{TIMEFRAMES.map((t) => <option key={t} value={t} disabled={!allowed.includes(t)}>{t}{allowed.includes(t) ? '' : ' (indisponível)'}</option>)}</select></label>
        </div>
        {market === 'binance' && <p className="muted">Dados de {env === 'production' ? 'produção' : 'homologação'} da Binance (a escolha é feita no painel Operar). O robô continua não enviando ordens.</p>}

        <div className="st-bar">
          <span className="muted">O que o robô segue</span>
          <span className="seg" role="group" aria-label="O que o robô segue">
            <button className={follow === 'indicator' ? 'on' : ''} aria-pressed={follow === 'indicator'} onClick={() => setFollow('indicator')}>Indicadores</button>
            <button className={follow === 'strategy' ? 'on' : ''} aria-pressed={follow === 'strategy'} onClick={() => setFollow('strategy')}>Estratégias</button>
          </span>
        </div>
        {follow === 'indicator' ? (
          <>
            <h4>Indicadores em {symbol} · {timeframe}</h4>
            <p className="muted">A vantagem é quanto as compras de cada um superaram, <b>no passado</b>, comprar em um candle qualquer (5 candles à frente, já com custo). A ordem é a do ranking da tela principal, que também olha 3 e 10 candles e rebaixa quem tem poucas compras ou vantagem instável. Não é recomendação e não garante o que vem: o robô serve justamente para conferir.</p>
            {ranked?.error && <p className="warn" role="alert">{ranked.error}</p>}
            <table className="rank">
              <thead><tr><th>Indicador</th><th>Vantagem</th><th>Compras</th><th>Estável</th></tr></thead>
              <tbody>{rows.map(({ id, s }) => (
                <tr key={id} className={chosenIds.includes(id) ? 'sel' : ''}>
                  <td><label className="pick"><input type="checkbox" checked={chosenIds.includes(id)} onChange={() => pick(id)} />{INDICATORS[id].label}</label></td>
                  {!ranked ? <td colSpan={3} className="muted">Calculando…</td> : !s ? <td colSpan={3} className="muted">{ranked.error ? '—' : 'menos de 5 compras no histórico'}</td> : (
                    <>
                      <td style={{ color: color(s.edgePct) }}>{s.edgePct > 0 ? '+' : ''}{s.edgePct.toFixed(2).replace('.', ',')} p.p.</td>
                      <td>{s.signals}{s.signals < SMALL_SAMPLE && <span className="jtag">amostra pequena</span>}</td>
                      <td title="A vantagem aparece nas duas metades do histórico?">{s.edgeFirstPct == null || s.edgeSecondPct == null ? '—' : s.stable ? 'sim' : 'não'}</td>
                    </>)}
                </tr>))}</tbody>
            </table>
          </>
        ) : (
          <>
            <h4>Estratégias em {symbol} · {timeframe}</h4>
            <p className="muted">Cada uma traz as próprias saídas, e o robô opera exatamente como no teste do histórico. O resultado ao lado é o do último teste das regras de agora, neste papel ou, na falta dele, no conjunto das ações líquidas da B3.</p>
            {!strategies ? <p className="muted">Carregando…</p> : (
              <table className="rank">
                <thead><tr><th>Estratégia</th><th>Teste</th><th>Vantagem</th><th title="Quantas operações um papel deu por ano no teste">Operações por ano</th></tr></thead>
                <tbody>{rowsS.map(({ x, no, t }) => (
                  <tr key={x.id} className={!no && pickedS.includes(x.id) ? 'sel' : ''}>
                    <td><span className="pick"><input type="checkbox" id={`estrategia-${x.id}`} disabled={!!no} checked={!no && pickedS.includes(x.id)} onChange={() => pickS(x.id)} /><label htmlFor={`estrategia-${x.id}`} title={summaryLine(x.def)}>{x.name}</label>
                      {ctx.onStrategy && <button className="link" onClick={() => ctx.onStrategy!(x.id)}>ver</button>}</span></td>
                    {no ? <td colSpan={3} className="muted">{no}</td> : !t ? <td colSpan={3} className="muted">ainda sem teste</td> : (
                      <><td title={baseLabel(t)}><VerdictBadge v={t.verdict} />{t.mode === 'symbol' && <small className="muted"> {baseLabel(t)}</small>}</td><td><Val n={t.edgePct} unit=" p.p." /></td><td>{num(t.perPaperYear, 1)}</td></>)}
                  </tr>))}</tbody>
              </table>)}
          </>)}

        <div className="robotform">
          <label className="field">Valor simulado ({market === 'b3' ? 'R$' : splitPair(symbol).quote})<input inputMode="decimal" value={capital} onChange={(e) => setCapital(e.target.value)} /></label>
          {follow === 'indicator' && <><label className="field">Stop loss % (opcional)<input inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} /></label>
          <label className="field">Stop gain % (opcional)<input inputMode="decimal" value={gain} onChange={(e) => setGain(e.target.value)} /></label></>}
          <button className="on" disabled={creating || over > 0 || !jobs.length || !timeframe || !(parseNum(capital) > 0)} onClick={create}>{jobs.length > 1 ? `Ligar robôs (${jobs.length})` : 'Ligar robô'}</button>
        </div>
        {list != null && <p className="muted"><b>{list.length} de {MAX_ROBOTS} robôs</b> · {free === 0 ? 'não há vaga' : `${free} ${free === 1 ? 'vaga' : 'vagas'}`}</p>}
        {over > 0 && <p className="warn" role="alert">{free === 0 ? 'Não há vaga para novos robôs.' : `Você marcou ${jobs.length}, mas só ${free === 1 ? 'há 1 vaga' : `há ${free} vagas`}. Desmarque ${over}.`} Nada foi criado. Para liberar, pare e exclua robôs na lista abaixo (parados também contam).</p>}
        <p className="muted">Marque um ou mais: é criado um robô para cada, com o mesmo valor, para comparar no mesmo período. {follow === 'strategy' && 'Para pôr a mesma estratégia em vários papéis de uma vez, use a página dela, na aba Estratégias. '}Só valem sinais de candles que fecharem a partir de agora.</p>
        {note && <p role="status">{note}</p>}
        {error && <p className="warn" role="alert">{error}</p>}
      </section>
      <section>
        <h4>Seus robôs{list != null && ` (${list.length} de ${MAX_ROBOTS})`}</h4>
        {list == null ? <span className="muted">Carregando…</span> : !list.length ? <span className="muted">Nenhum robô ainda.</span> : (
          <table className="robots"><thead><tr><th>Papel</th><th>Segue</th><th>Situação</th><th>Capital</th><th title="Dinheiro parado mais o valor do que está comprado, pelo último preço">Saldo atual</th><th title="Saldo atual menos o capital">Ganho/perda</th><th title="Ganho ou perda do robô, em % do capital">Robô</th><th title="Quanto daria comprar quando o robô foi ligado e não fazer mais nada">Comprar e segurar</th><th title="Operações encerradas">Op.</th><th /></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id} className={r.id === current?.id ? 'sel' : ''}>
                <td><button className="link" onClick={() => setSelected(r.id)}>{r.symbol} · {r.timeframe}</button>{r.env === 'testnet' && <span className="jtag">Homologação</span>}</td>
                <td>{r.strategyId != null && ctx.onStrategy ? <button className="link" title="Abrir a estratégia" onClick={() => ctx.onStrategy!(r.strategyId!)}>🧭 {robotLabel(r)}</button> : <>{r.strategy && '🧭 '}{robotLabel(r)}</>}</td>
                <td>{r.status === 'stopped' ? 'Parado' : r.state.position ? 'Comprado' : 'Esperando'}</td>
                <td>{money(r.capital, currencyOf(r))}</td>
                <td>{money(equity(r.state), currencyOf(r))}</td>
                <td style={{ color: color(profitOf(r)) }}>{signedMoney(profitOf(r), currencyOf(r))}</td>
                <td style={{ color: color(gainOf(r)) }}>{pct(gainOf(r))}</td>
                <td style={{ color: color(holdOf(r)) }}>{pct(holdOf(r))}</td>
                <td>{r.state.trades.length}</td>
                <td>
                  <button onClick={() => setCharted(r)}>Gráfico</button>{' '}
                  {r.status === 'running'
                    ? <button onClick={() => { if (confirm(`Parar o robô de ${r.symbol}? A posição simulada é encerrada e ele não volta a rodar.`)) send('/api/robots', 'PATCH', { id: r.id }); }}>Parar</button>
                    : <button onClick={() => { if (confirm(`Excluir o robô de ${r.symbol} e o histórico dele?`)) send(`/api/robots?id=${r.id}`, 'DELETE'); }}>Excluir</button>}
                </td>
              </tr>))}</tbody>
          </table>)}
        {!!list?.length && <p className="muted">Cada robô tem o <b>seu próprio saldo</b>: o que um ganha ou perde não muda os outros. <b>Robô</b> é o ganho ou a perda dele em % do capital. <b>Comprar e segurar</b> é quanto daria comprar o papel quando o robô foi ligado e não fazer mais nada: se o robô fica abaixo, o sinal não ajudou no período. Os dois contam o que ainda está comprado, pelo último preço, e valem até o último candle que o robô processou. Na B3, para poupar a cota da brapi, ele consulta uma vez por candle (no máximo a cada hora): o saldo e os avisos podem atrasar até esse tempo. No diário das ações ele usa o arquivo oficial da B3, que sai à noite, entre 20h30 e 21h30: as operações do dia aparecem depois disso, com os preços do dia.</p>}
      </section>
      {current && <Detail r={current} />}
      {charted && (
        <Modal title={`${charted.symbol} · ${charted.timeframe} · ${robotLabel(charted)}`} wide onClose={() => setCharted(null)}>
          <RobotChart id={charted.id} />
        </Modal>)}
      <p className="muted">Desconta 0,1% de custo por operação (0,2% nos robôs de estratégia, como no teste dela); não considera impostos, falta de liquidez nem desdobramentos durante a posição. Poucas operações não provam nada, e entre muitos robôs algum se destaca por sorte.</p>
    </div>
  );
}
