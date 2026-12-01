'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Chart, { type ChartOrder, type NewsMark } from './Chart';
import SymbolInput from './SymbolInput';
import MarketLogo from './MarketLogo';
import AssetLogo from './AssetLogo';
import Modal from './Modal';
import HistoryBadge from './HistoryBadge';
import HealthBanner from './HealthBanner';
import { TOOLS } from './tools/registry';
import IndicatorHelpModal from './IndicatorHelpModal';
import RankingHelpModal from './RankingHelpModal';
import { useSignalNotifier } from './useSignalNotifier';
import { useStopNotifier } from './useStopNotifier';
import { hitOf } from '@/lib/portfolio';
import { useNewsNotifier } from './useNewsNotifier';
import { useBinanceEnv } from './useBinanceEnv';
import { useNewCandle } from './useNewCandle';
import { useBinanceStream } from './useBinanceStream';
import { MARKET_IDS, MARKETS, fmtPrice, type MarketId } from '@/lib/markets';
import { availableOn, INDICATORS, INDICATOR_IDS, type IndicatorId } from '@/lib/indicators';
import { triggerLevels } from '@/lib/levels';
import { candleLabel, candlesLate } from '@/lib/stale';
import { TIMEFRAMES, type Candle, type Timeframe } from '@/lib/types';
import type { Suggestion } from '@/lib/suggest';
import type { Trade } from '@/lib/backtest';
import type { NewsResponse } from '@/lib/news/types';

type Profile = { id: number; name: string; market: MarketId; symbol: string; timeframe: string; indicators: string[] };
type Quote = { price: number; changePct: number | null };
const j = (url: string, method = 'GET', body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

export default function Dashboard() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  // de qual mercado/papel/timeframe são os candles na tela (não o selecionado, que muda antes de os dados chegarem)
  const [candlesKey, setCandlesKey] = useState('');
  const [sugg, setSugg] = useState<Suggestion[]>([]);
  const [err, setErr] = useState('');
  const [live, setLive] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState('');
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [rankHelp, setRankHelp] = useState(false); // explicação do ranking aberta
  const [helpId, setHelpId] = useState<IndicatorId | null>(null); // indicador cuja explicação está aberta
  const [planB3, setPlanB3] = useState<string[] | null>(null);
  const [freeB3, setFreeB3] = useState<string[]>([]); // papéis de teste da brapi, sem limite de timeframe
  const blocked = (tf: string, p: { market: string; symbol: string }) => p.market === 'b3' && planB3 != null && !planB3.includes(tf) && !freeB3.includes(p.symbol); // timeframes liberados no plano da brapi (null = sem restrição conhecida)
  const [signals, setSignals] = useState(true);
  const [showNews, setShowNews] = useState(false); // marcar no gráfico os candles com notícia do papel
  const [newsMarks, setNewsMarks] = useState<NewsMark[]>([]);
  const [toolId, setToolId] = useState<string | null>(null);
  // aba Robôs: fica montada depois de aberta, para não perder o que foi escolhido; `n` recomeça o formulário (“Acompanhar”)
  const [view, setView] = useState<'chart' | 'robots'>('chart');
  const [robots, setRobots] = useState<{ n: number; preset: { symbol: string; indicator: IndicatorId } | null; from: { market: MarketId; symbol: string; timeframe: string } } | null>(null);
  const profile = profiles.find((p) => p.id === activeId);
  const [binEnv, , envReady] = useBinanceEnv();
  const dataEnv = profile?.market === 'binance' ? binEnv : 'production'; // B3 não tem ambiente de teste
  const q_env = `&env=${dataEnv}`;
  const notifier = useSignalNotifier(profile, dataEnv, envReady);
  useNewsNotifier();
  const stops = useStopNotifier();
  const hits = (stops.positions ?? []).filter((p) => hitOf(p));
  const tools = TOOLS.filter((t) => !t.markets || (profile && t.markets.includes(profile.market)));
  const tool = tools.find((t) => t.id === toolId);

  useEffect(() => {
    j('/api/profiles').then((r) => r.json()).then((ps: Profile[]) => { setProfiles(ps); setActiveId(ps[0]?.id ?? null); });
    j('/api/plan').then((r) => r.json()).then((b) => { setPlanB3(Array.isArray(b.b3) ? b.b3 : null); setFreeB3(Array.isArray(b.free) ? b.free : []); }).catch(() => {});
    try { setLive(localStorage.getItem('prophet_live') === '1'); setSignals(localStorage.getItem('prophet_signals') !== '0'); setShowNews(localStorage.getItem('prophet_news') === '1'); } catch {}
  }, []);

  const key = profile && envReady && `${profile.market}|${dataEnv}|${profile.symbol}|${profile.timeframe}`;
  const keyRef = useRef(key);
  keyRef.current = key;
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null); // quando o ranking e os gatilhos foram calculados
  const [reload, setReload] = useState(0); // recarga pedida depois de importar o histórico
  useEffect(() => {
    if (!profile || !envReady) return;
    setErr(''); setSugg([]); setUpdatedAt(null);
    const q = `market=${profile.market}&symbol=${profile.symbol}&tf=${profile.timeframe}${q_env}`;
    // Se o usuário trocar de papel/timeframe antes da resposta chegar, a resposta velha é descartada
    let stale = false;
    j(`/api/candles?${q}`).then(async (r) => { const body = await r.json(); if (stale) return; if (r.ok) { setCandles(body); setCandlesKey(`${key}|${reload}`); } else { setCandles([]); setErr(body.error); } }).catch(() => {});
    j(`/api/suggest?${q}`).then(async (r) => { const body = await r.json(); if (!stale && r.ok) { setSugg(body); setUpdatedAt(new Date()); } }).catch(() => {});
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);

  // Preço real (yfinance): consulta a cada 15 s enquanto estiver ligado
  const symbol = profile?.symbol, market = profile?.market;
  // Binance: websocket público (tempo real); o polling HTTP só roda enquanto o websocket não estiver conectado
  const stream = useBinanceStream(live && market === 'binance' && envReady, symbol, profile?.timeframe, dataEnv);
  const viaWs = market === 'binance' && stream.connected && stream.price != null;

  // Notícias no gráfico: cada notícia cai no primeiro candle que podia reagir a ela
  const timeframe = profile?.timeframe;
  useEffect(() => {
    setNewsMarks([]);
    if (!showNews || !symbol || !market || !timeframe) return;
    let stop = false;
    const load = async () => {
      const r = await j(`/api/news?market=${market}&symbol=${symbol}&tf=${timeframe}`).catch(() => null);
      if (!r?.ok || stop) return;
      const body: NewsResponse = await r.json();
      if (stop) return;
      const count = new Map<number, number>();
      for (const n of body.symbol) if (n.reaction?.firstTime != null) count.set(n.reaction.firstTime, (count.get(n.reaction.firstTime) ?? 0) + 1);
      setNewsMarks([...count].map(([time, c]) => ({ time, count: c })));
    };
    load(); const t = setInterval(load, 5 * 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [showNews, symbol, market, timeframe]);

  // Candle novo (o anterior fechou): busca os candles e refaz o backtest/gatilhos, sem limpar a tela
  const refreshing = useRef(false);
  const lastTime = candles.at(-1)?.time;
  useNewCandle(lastTime, profile?.timeframe as Timeframe | undefined, live && viaWs ? stream.candle?.time : undefined, async () => {
    if (!profile || !envReady || lastTime == null || refreshing.current) return;
    const asked = key, q = `market=${profile.market}&symbol=${profile.symbol}&tf=${profile.timeframe}${q_env}`;
    refreshing.current = true;
    try {
      const r = await j(`/api/candles?${q}`);
      if (!r.ok) return;
      const body: Candle[] = await r.json();
      if (keyRef.current !== asked || (body.at(-1)?.time ?? 0) <= lastTime) return; // trocou de papel, ou o candle novo ainda não veio
      const s = await j(`/api/suggest?${q}`);
      const next = s.ok ? await s.json() : null;
      if (keyRef.current !== asked) return;
      setCandles(body);
      if (next) { setSugg(next); setUpdatedAt(new Date()); }
    } catch {} finally { refreshing.current = false; }
  });
  useEffect(() => {
    setQuote(null); setQuoteErr('');
    if (!live || !symbol || !market || viaWs || !envReady) return;
    let stop = false;
    const tick = async () => {
      const r = await j(`/api/quote?market=${market}&symbol=${symbol}${q_env}`);
      const body = await r.json();
      if (stop) return;
      if (r.ok) { setQuote(body); setQuoteErr(''); } else setQuoteErr(body.error ?? 'erro');
    };
    tick();
    const id = setInterval(tick, MARKETS[market].quoteEveryMs);
    return () => { stop = true; clearInterval(id); };
  }, [live, symbol, market, viaWs, dataEnv, envReady]);
  // Binance: ordens abertas do usuário no ambiente selecionado, desenhadas como linhas de preço no gráfico
  const [openOrders, setOpenOrders] = useState<ChartOrder[]>([]);
  const [ordersErr, setOrdersErr] = useState('');
  useEffect(() => {
    setOpenOrders([]); setOrdersErr('');
    if (market !== 'binance' || !symbol || !envReady) return;
    let stop = false, id: ReturnType<typeof setInterval> | undefined;
    const load = async () => {
      const r = await j(`/api/trade/orders?env=${dataEnv}&symbol=${symbol}`).catch(() => null);
      if (stop || !r) return;
      if (r.status === 404) { clearInterval(id); return; } // sem chaves neste ambiente: não insiste
      const b = await r.json().catch(() => ({}));
      if (stop) return;
      if (!r.ok) { setOrdersErr(b.error ?? `erro ${r.status}`); return; }
      setOrdersErr(''); setOpenOrders(b.open ?? []);
    };
    load(); id = setInterval(load, 15_000);
    return () => { stop = true; clearInterval(id); };
  }, [market, symbol, dataEnv, envReady]);
  const shown: Quote | null = viaWs ? { price: stream.price!, changePct: stream.changePct } : quote;

  // Candles atrasados (o provedor ainda não publicou): não desenha o preço de agora num candle antigo e avisa
  const [, setClock] = useState(0);
  useEffect(() => { const t = setInterval(() => setClock((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const lateSince = profile && lastTime != null && candlesKey === `${key}|${reload}` && candlesLate(lastTime, profile.timeframe as Timeframe, Date.now() / 1000, MARKETS[profile.market].alwaysOpen)
    ? candleLabel(lastTime, profile.timeframe as Timeframe) : null;

  // Aba B3 num timeframe que o plano não permite (salva antes, ou depois de aprender o limite): volta para o primeiro liberado
  useEffect(() => {
    if (profile && blocked(profile.timeframe, profile)) { const ok = TIMEFRAMES.find((t) => !blocked(t, profile)); if (ok) update({ timeframe: ok }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planB3, freeB3, profile?.market, profile?.symbol, profile?.timeframe]);
  const toggleSignals = () => { const v = !signals; setSignals(v); try { localStorage.setItem('prophet_signals', v ? '1' : '0'); } catch {} };
  // o VWAP continua salvo na aba, mas não é desenhado nem avaliado do diário para cima
  const indicators = useMemo(() => (profile?.indicators ?? []).filter((id) => availableOn(id, profile!.timeframe)), [profile?.indicators, profile?.timeframe]);
  // Níveis de gatilho de cada indicador ligado ou sugerido: aparecem dentro do cartão do indicador
  const levelIds = useMemo(() => [...new Set([...indicators, ...sugg.map((x) => x.id)])].filter((x) => x in INDICATORS) as IndicatorId[], [indicators, sugg]);
  const levels = useMemo(() => (candles.length && profile ? triggerLevels(candles, levelIds) : []), [candles, levelIds]);
  const cards = [
    ...sugg.map((x) => ({ id: x.id as IndicatorId, label: x.label, s: x as Suggestion | null })),
    ...indicators.filter((id) => id in INDICATORS && !sugg.some((x) => x.id === id)).map((id) => ({ id: id as IndicatorId, label: INDICATORS[id as IndicatorId].label, s: null })),
  ];
  const levelOf = (id: string) => levels.find((l) => l.id === id);
  const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
  const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2).replace('.', ',')}`;
  const px = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toggleLive = () => { const v = !live; setLive(v); try { localStorage.setItem('prophet_live', v ? '1' : '0'); } catch {} };

  const update = (patch: Partial<Profile>) => {
    if (!profile) return;
    const next = { ...profile, ...patch, ...(patch.symbol ? { name: patch.symbol } : {}) }; // a aba leva o nome do papel
    if (patch.market && patch.market !== profile.market) { next.symbol = MARKETS[patch.market].defaultSymbol; next.name = next.symbol; setCandles([]); setQuote(null); }
    setProfiles((ps) => ps.map((p) => (p.id === next.id ? next : p)));
    j('/api/profiles', 'PUT', next);
  };
  const closeTab = async (p: Profile) => {
    if (!confirm(`Deseja realmente fechar a aba ${p.symbol} (${p.timeframe})?\n\nOs indicadores escolhidos nela são esquecidos e o sino deixa de acompanhar este papel por ela.`)) return;
    const r = await j(`/api/profiles?id=${p.id}`, 'DELETE');
    if (!r.ok) return;
    const i = profiles.findIndex((x) => x.id === p.id), rest = profiles.filter((x) => x.id !== p.id);
    setProfiles(rest);
    if (p.id === activeId) setActiveId((rest[i] ?? rest[i - 1])?.id ?? null);
  };
  // Papel escolhido na varredura: usa a aba dele, se já existir, ou cria uma no diário
  const openSymbol = async (symbol: string) => {
    setToolId(null); setView('chart');
    const had = profiles.find((p) => p.market === 'b3' && p.symbol === symbol);
    if (had) { setActiveId(had.id); return; }
    const created: Profile = await (await j('/api/profiles', 'POST', { market: 'b3' })).json();
    const next = { ...created, symbol, name: symbol, timeframe: '1d' };
    await j('/api/profiles', 'PUT', next);
    setProfiles((ps) => [...ps, next]);
    setActiveId(next.id);
  };
  const toggle = (id: string) => update({ indicators: profile!.indicators.includes(id) ? profile!.indicators.filter((x) => x !== id) : [...profile!.indicators, id] });

  const openRobots = (indicator?: IndicatorId) => {
    const from = profile ? { market: profile.market, symbol: profile.symbol, timeframe: profile.timeframe } : { market: 'b3' as MarketId, symbol: MARKETS.b3.defaultSymbol, timeframe: '1d' };
    setRobots((r) => (r && !indicator ? r : { n: (r?.n ?? 0) + 1, preset: indicator ? { symbol: from.symbol, indicator } : null, from }));
    setView('robots'); setToolId(null);
  };
  const ctx = profile && { market: profile.market, symbol: profile.symbol, timeframe: profile.timeframe, candles, indicators: profile.indicators, onTrades: setTrades, onOpen: openSymbol, onPortfolioChange: stops.reload, env: dataEnv, timeframes: TIMEFRAMES.filter((t) => !blocked(t, profile)) };
  const RobotView = TOOLS.find((t) => t.tab)!.Panel;

  return (
    <div className="app">
      <div className="main">
        <div className="bar topbar">
          <b className="brand">Prophet</b>
          {profile && view === 'chart' && (
            <>
              <select aria-label="Mercado" value={profile.market} onChange={(e) => update({ market: e.target.value as MarketId })}>
                {MARKET_IDS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}
              </select>
              <MarketLogo market={profile.market} />
              <SymbolInput symbol={profile.symbol} market={profile.market} env={dataEnv} onSelect={(s) => update({ symbol: s })} />
              {profile.market === 'binance' && <span className={`envtag ${binEnv}`} title={binEnv === 'production' ? 'Ordens usam dinheiro real (muda no painel Operar)' : 'Ambiente de teste: sem dinheiro real (muda no painel Operar)'}>{binEnv === 'production' ? 'Produção' : 'Homologação'}</span>}
              <button className={live ? 'on' : ''} onClick={toggleLive} title={profile.market === 'b3' ? 'Cotação em tempo quase real via yfinance' : 'Preço e candle ao vivo por websocket da Binance (cai para consulta a cada 5 s se desconectar)'}>Preço real</button>
              {live && shown && <span><b>{fmtPrice(profile.market, profile.symbol, shown.price)}</b>{shown.changePct != null && <span style={{ color: shown.changePct >= 0 ? '#26a69a' : '#ef5350' }}> {shown.changePct >= 0 ? '+' : ''}{shown.changePct.toFixed(2)}%</span>}{viaWs && <span className="muted" title="Websocket da Binance conectado"> ●</span>}</span>}
              {lateSince && !(live && viaWs) && <span className="latetag" role="status" title="O provedor dos candles ainda não publicou os mais recentes. O preço atual não é desenhado no gráfico até eles chegarem. Antes de operar, confira o preço na corretora.">⚠️ Candles só até {lateSince}</span>}
              {profile.market === 'b3' && <HistoryBadge key={profile.symbol} symbol={profile.symbol} onReload={() => setReload((n) => n + 1)} />}
              {ordersErr && <span className="muted" style={{ color: '#f85149' }} title={ordersErr}>ordens indisponíveis: {ordersErr.slice(0, 70)}</span>}
              {live && !viaWs && quoteErr && <span className="muted" title={quoteErr}>cotação indisponível</span>}
            </>
          )}
          <span className="grow" />
          <button onClick={async () => { await j('/api/auth/logout', 'POST'); location.href = '/login'; }}>Sair</button>
        </div>
        <HealthBanner />
        {hits.length > 0 && (
          <div className="stopbanner" role="alert">
            {hits.map((p) => <span key={p.id}>{hitOf(p) === 'loss' ? '🛑' : '🎯'} <b>{p.symbol}</b> atingiu o {hitOf(p) === 'loss' ? 'stop loss' : 'stop gain'}</span>)}
            <button onClick={() => setToolId('carteira')}>Ver carteira</button>
          </div>)}
        <div className="tabs">
          <div className={`tab${view === 'robots' ? ' on' : ''}`}>
            <button className="tabname" aria-pressed={view === 'robots'} onClick={() => openRobots()}>🤖 Robôs</button>
          </div>
          {profiles.map((p) => (
            <div key={p.id} className={`tab${view === 'chart' && p.id === activeId ? ' on' : ''}`}>
              <button className="tabname" aria-pressed={view === 'chart' && p.id === activeId} onClick={() => { setActiveId(p.id); setView('chart'); }}>{p.symbol}<AssetLogo market={p.market} symbol={p.symbol} /></button>
              <button className="tabx" aria-label={`Fechar aba ${p.symbol}`} title="Fechar aba" onClick={() => closeTab(p)}>×</button>
            </div>))}
          <button className="tabadd" aria-label="Nova aba" title="Nova aba" onClick={async () => { const p = await (await j('/api/profiles', 'POST', { market: profile?.market ?? 'b3' })).json(); setProfiles([...profiles, p]); setActiveId(p.id); setView('chart'); }}>+</button>
        </div>
        {robots && (
          <div className="robotview" hidden={view !== 'robots'}>
            <RobotView key={robots.n} ctx={{ ...robots.from, candles: [], indicators: [], preset: robots.preset, blocked }} />
          </div>)}
        {profile && view === 'chart' && (
          <>
            <div className="bar toolbar">
              <span className="seg" role="group" aria-label="Timeframe">
                {TIMEFRAMES.map((t) => { const off = blocked(t, profile); return <button key={t} className={t === profile.timeframe ? 'on' : ''} disabled={off} title={off ? `Indisponível para ${profile.symbol} no seu plano da brapi (permitidos: ${planB3!.join(', ')})` : undefined} onClick={() => update({ timeframe: t })}>{t}</button>; })}
              </span>
              <span className="sep" />
              <button className={`bell${notifier.on ? ' on' : ''}`} aria-pressed={notifier.on} aria-label="Avisar sinais" title={notifier.on ? (notifier.telegram ? 'Sino ligado: avisa quando qualquer indicador der sinal, no navegador e pelo Telegram (todas as suas abas). Clique para desligar.' : 'Sino ligado: avisa no navegador quando qualquer indicador der sinal. Para receber com o app fechado, cadastre seu chat no painel Telegram.') : 'Avisar quando qualquer indicador der sinal'} onClick={notifier.toggle}>{notifier.on ? '🔔 Avisando' : '🔕 Avisar'}</button>
              <button className={signals ? 'on' : ''} onClick={toggleSignals} title="Setas de compra/venda no gráfico para os indicadores ligados">Sinais no gráfico</button>
              <button className={showNews ? 'on' : ''} title="Marca no gráfico os candles com notícia do papel (lista no painel Notícias)" onClick={() => { const v = !showNews; setShowNews(v); try { localStorage.setItem('prophet_news', v ? '1' : '0'); } catch {} }}>Notícias no gráfico</button>
              <span className="sep" />
              {INDICATOR_IDS.map((id) => {
                const off = !availableOn(id, profile.timeframe);
                return (
                  <span className="indgrp" key={id}>
                    <button className={!off && profile.indicators.includes(id) ? 'on' : ''} disabled={off} title={off ? 'Só em timeframes de minutos' : undefined} onClick={() => toggle(id)}>{INDICATORS[id].label}</button>
                    <button className="help" aria-label={`Como funciona: ${INDICATORS[id].label}`} title="Como funciona" onClick={() => setHelpId(id)}>?</button>
                  </span>);
              })}
              {notifier.note && <span className="muted">{notifier.note}</span>}
              {notifier.on && !notifier.telegram && <span className="muted">Cadastre o Telegram para ser avisado com o app fechado.</span>}
            </div>
            <div className="workspace">
              <div className="panel chartcol">
                {err ? <span style={{ color: '#f85149' }}>{err}</span> : <Chart viewKey={candlesKey} market={profile.market} candles={candles} indicators={indicators} livePrice={live && !lateSince ? shown?.price : null} liveCandle={live && viaWs ? stream.candle : null} showSignals={signals} trades={trades} orders={openOrders} news={newsMarks} />}
              </div>
              <aside className="panel suggest">
                <div className="sughead"><b>Indicadores sugeridos</b><button className="help" aria-label="Como ler os indicadores sugeridos" title="Como ler os indicadores sugeridos" onClick={() => setRankHelp(true)}>?</button></div>
                <p className="muted">{profile.symbol} · {profile.timeframe}. Ordenados por quanto as compras de cada indicador superaram, no passado, comprar em um candle qualquer (a régua). Em cada cartão, o preço de fechamento que faria o indicador dar sinal hoje. Para escolher um, comece pela “Vantagem” e confira quantas compras há (veja o ?). Não é recomendação.</p>
                {updatedAt && <p className="muted" title="Recalculado quando um candle novo aparece">Calculado às {updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>}
                {cards.map(({ id, label, s }) => {
                  const l = levelOf(id), last = candles.at(-1)?.close ?? 0;
                  return (
                    <div className="sugcard" key={id}>
                      <div className="sughead">
                        <b>{label}</b>
                        <button className="help" aria-label={`Como funciona: ${label}`} title="Como funciona" onClick={() => setHelpId(id)}>?</button>
                        <span className="grow" />
                        <button disabled={profile.indicators.includes(id)} onClick={() => toggle(id)}>{profile.indicators.includes(id) ? 'Em uso' : 'Aplicar'}</button>
                      </div>
                      {s ? (
                        <>
                          <div className="sugrow"><span>Compras: <b>{s.signals}</b></span><span>Acerto: <b>{pct(s.hitRate)}</b> <span className="muted">(régua {pct(s.baseHitRate)})</span></span></div>
                          <div className="sugrow"><span>Ret. líq.: <b>{signed(s.avgReturnPct)}%</b> <span className="muted">(régua {signed(s.baseAvgPct)}%)</span></span></div>
                          <div className="sugrow"><span>Vantagem: <b style={{ color: s.edgePct > 0 ? '#26a69a' : '#ef5350' }}>{signed(s.edgePct)} p.p.</b></span></div>
                          {s.edgeFirstPct != null && s.edgeSecondPct != null && <div className="sugrow"><span>1ª metade <b>{signed(s.edgeFirstPct)}</b></span><span>2ª metade <b>{signed(s.edgeSecondPct)}</b></span></div>}
                          {s.edgePct <= 0 ? <div className="sugwarn">Não superou a régua</div> : !s.stable && <div className="sugwarn">Vantagem instável entre as duas metades</div>}
                          {s.sell && <div className="sugrow muted"><span>Vendas: {s.sell.signals} · caiu depois em {pct(s.sell.fallRate)} (régua {pct(s.sell.baseFallRate)})</span></div>}
                        </>
                      ) : <div className="muted">Sem dados suficientes de sinais.</div>}
                      {l && (
                        <div className="suglevels">
                          {l.active !== 0 && <div style={{ color: l.active > 0 ? '#26a69a' : '#ef5350' }}>Sinal de {l.active > 0 ? 'compra' : 'venda'} agora</div>}
                          {l.buy != null && <div style={{ color: '#26a69a' }}>Compra se fechar {l.buy >= last ? 'acima de' : 'abaixo de'} {px(l.buy)}</div>}
                          {l.sell != null && <div style={{ color: '#ef5350' }}>Venda se fechar {l.sell >= last ? 'acima de' : 'abaixo de'} {px(l.sell)}</div>}
                          {l.buy == null && l.sell == null && l.active === 0 && <div className="muted">Sem gatilho a ±15% do preço atual</div>}
                        </div>
                      )}
                      <button className="follow" title="Abre a aba Robôs já com este indicador" onClick={() => openRobots(id)}>Acompanhar</button>
                    </div>);
                })}
                {!cards.length && <span className="muted">Sem dados suficientes de sinais.</span>}
              </aside>
            </div>
          </>
        )}
      </div>
      {rankHelp && profile && <RankingHelpModal symbol={profile.symbol} timeframe={profile.timeframe} onClose={() => setRankHelp(false)} />}
      {helpId && <IndicatorHelpModal id={helpId} onClose={() => setHelpId(null)} />}
      {tool?.Panel && ctx && (tool.modal ? (
        <Modal title={tool.title} wide onClose={() => setToolId(null)}><tool.Panel ctx={ctx} /></Modal>
      ) : (
        <section className="toolpanel">
          <header><b>{tool.title}</b><button aria-label="Fechar" onClick={() => setToolId(null)}>×</button></header>
          <div className="toolbody"><tool.Panel ctx={ctx} /></div>
        </section>
      ))}
      <nav className="rail" aria-label="Ferramentas">
        {tools.map((t) => (
          <button key={t.id} title={t.title} aria-label={t.title} className={(t.tab ? view === 'robots' : t.id === toolId) ? 'on' : ''} onClick={() => { if (!t.tab) setToolId(t.id === toolId ? null : t.id); else if (view === 'robots') setView('chart'); else openRobots(); }}>{t.icon}</button>
        ))}
      </nav>
    </div>
  );
}
