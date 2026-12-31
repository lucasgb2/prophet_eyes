'use client';
import { useEffect, useRef, useState } from 'react';
import { createChart, LineType, type IChartApi, type ISeriesApi, type SeriesMarker, type UTCTimestamp } from 'lightweight-charts';
import { call } from './api';
import { cap, count, pct } from './format';
import { crosshairLabel, isIntraday, tickLabel } from '@/lib/chart-time';
import { fmtPrice, pricePrecision, type MarketId } from '@/lib/markets';
import type { Strategy } from '@/lib/strategy';
import type { ChartOp, StrategyChart } from '@/lib/strategy-chart';
import { describeCond } from '@/lib/strategy-text';
import type { Timeframe } from '@/lib/types';

/** Operação que a lista pediu para mostrar. */
export type Focus = { symbol: string; entryTime: number };
type Loaded = StrategyChart & { symbol: string; market: MarketId; timeframe: Timeframe };

const GAIN = '#26a69a', LOSS = '#ef5350', BUY = '#2f81f7', STEP = '#e3b341';
// o que a regra olha (médias, máximas e mínimas): violeta e cinza, que não se confundem com ganho, perda, compra e passos
const GUIDES = ['#b392f0', '#8b949e', '#6f5fb0', '#5c6570'];
const NUMBERS = ['①', '②', '③', '④', '⑤'];
const REASON: Record<string, string> = { stop: 'no stop loss', alvo: 'no stop gain', tempo: 'pelo prazo', 'sinal contrário': 'pela condição de venda' };
const ALL_LINKED = 60; // acima disto, só a operação escolhida ganha o tracejado de entrada a saída
const ts = (t: number) => t as UTCTimestamp;

/** Cada operação sobre os candles; na escolhida, em que candle cada passo se cumpriu, o stop e o alvo. */
export default function TradesChart({ test, def, papers, focus }: { test: number; def: Strategy; papers: { symbol: string; n: number }[]; focus: Focus | null }) {
  const [symbol, setSymbol] = useState(papers[0]?.symbol ?? '');
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [k, setK] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<{ api: IChartApi; main: ISeriesApi<'Candlestick'> } | null>(null);
  const wanted = useRef<Focus | null>(null);

  useEffect(() => {
    if (!focus) return;
    wanted.current = focus; setSymbol(focus.symbol);
    if (data?.symbol === focus.symbol) setK(Math.max(0, data.ops.findIndex((o) => o.entryTime === focus.entryTime)));
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!symbol) return;
    let stale = false;
    setError('');
    call(`/api/strategies/chart?test=${test}&symbol=${symbol}`).then((r) => {
      if (stale) return;
      if (!r.ok) { setData(null); setError(r.error); return; }
      const d: Loaded = r.body, at = wanted.current?.symbol === d.symbol ? d.ops.findIndex((o) => o.entryTime === wanted.current!.entryTime) : -1;
      setK(at >= 0 ? at : Math.max(0, d.ops.length - 1));
      setData(d);
    });
    return () => { stale = true; };
  }, [test, symbol]);

  // o gráfico: candles e o que a regra olha neles
  useEffect(() => {
    if (!box.current || !data?.candles.length) return;
    const times = data.candles.map((c) => c.time);
    const api = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: '#161b22' }, textColor: '#8b949e' },
      grid: { vertLines: { color: '#222a34' }, horzLines: { color: '#222a34' } },
      ...(isIntraday(times)
        ? { timeScale: { timeVisible: true, tickMarkFormatter: (t: unknown, type: number) => tickLabel(t as number, type) }, localization: { timeFormatter: (t: unknown) => crosshairLabel(t as number) } }
        : { timeScale: { timeVisible: false } }),
    });
    const main = api.addCandlestickSeries({ upColor: GAIN, downColor: LOSS, borderVisible: false, wickUpColor: GAIN, wickDownColor: LOSS });
    const prec = pricePrecision(data.market, data.candles[data.candles.length - 1].close);
    main.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 10 ** -prec } });
    main.setData(data.candles.map((c) => ({ ...c, time: ts(c.time) })));
    data.lines.forEach((l, i) => api.addLineSeries({ color: GUIDES[i], lineWidth: l.level ? 1 : 2, lineType: l.level ? LineType.WithSteps : LineType.Simple, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }).setData(l.points.map((p) => ({ time: ts(p.time), value: p.value }))));
    chart.current = { api, main };
    return () => { chart.current = null; api.remove(); };
  }, [data]);

  // as operações, com destaque para a escolhida
  useEffect(() => {
    const c = chart.current, op = data?.ops[k];
    if (!c || !data) return;
    const marks: SeriesMarker<UTCTimestamp>[] = data.ops.flatMap((o) => [
      { time: ts(o.entryTime), position: 'belowBar' as const, shape: 'arrowUp' as const, color: BUY },
      { time: ts(o.exitTime), position: 'aboveBar' as const, shape: 'arrowDown' as const, color: o.retPct >= 0 ? GAIN : LOSS, text: pct(o.retPct, 1) }]);
    op?.steps.forEach((t, i) => marks.push({ time: ts(t), position: 'belowBar', shape: 'circle', color: STEP, text: NUMBERS[i] }));
    c.main.setMarkers(marks.sort((a, b) => (a.time as number) - (b.time as number)));

    const extra: ISeriesApi<'Line'>[] = [];
    const segment = (color: string, from: [number, number], to: [number, number], style: 1 | 2) => {
      if (to[0] <= from[0]) return;
      const l = c.api.addLineSeries({ color, lineWidth: 2, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      l.setData([{ time: ts(from[0]), value: from[1] }, { time: ts(to[0]), value: to[1] }]);
      extra.push(l);
    };
    data.ops.forEach((o, i) => { if (i === k || data.ops.length <= ALL_LINKED) segment(o.retPct >= 0 ? GAIN : LOSS, [o.entryTime, o.entryPrice], [o.exitTime, o.exitPrice], 2); });
    if (op) {
      const signal = op.steps[op.steps.length - 1] ?? op.entryTime;
      if (op.stop != null) segment(LOSS, [signal, op.stop], [op.exitTime, op.stop], 1);
      if (op.target != null) segment(GAIN, [signal, op.target], [op.exitTime, op.target], 1);
      const at = (t: number) => data.candles.findIndex((x) => x.time === t), from = at(op.steps[0] ?? op.entryTime), to = at(op.exitTime);
      // a operação com folga dos dois lados; perto do fim dos dados, mostra mais passado em vez de espaço vazio
      const right = Math.max(to + 15, from + 60), excess = Math.max(0, right - (data.candles.length + 4));
      c.api.timeScale().setVisibleLogicalRange({ from: from - 30 - excess, to: right - excess });
    } else c.api.timeScale().setVisibleLogicalRange({ from: data.candles.length - 120, to: data.candles.length + 3 });
    return () => { if (chart.current === c) extra.forEach((l) => c.api.removeSeries(l)); };
  }, [data, k]);

  const op: ChartOp | undefined = data?.ops[k], tested = papers.find((p) => p.symbol === data?.symbol)?.n;
  const px = (n: number) => fmtPrice(data!.market, data!.symbol, n);
  const day = (t: number) => { const s = crosshairLabel(t); return isIntraday(data!.candles.map((c) => c.time)) ? s : s.slice(0, 8); };
  return (
    <>
      <div className="st-bar">
        {papers.length > 1 && (
          <label className="muted">Papel{' '}
            <select value={symbol} onChange={(e) => { wanted.current = null; setSymbol(e.target.value); }}>
              {papers.map((p) => <option key={p.symbol} value={p.symbol}>{p.symbol} ({count(p.n, 'operação', 'operações')})</option>)}</select></label>)}
        {data && data.ops.length > 0 && (
          <span className="st-nav"><button aria-label="Operação anterior" disabled={k <= 0} onClick={() => setK(k - 1)}>◀</button>
            <span>Operação {k + 1} de {data.ops.length}</span>
            <button aria-label="Próxima operação" disabled={k >= data.ops.length - 1} onClick={() => setK(k + 1)}>▶</button></span>)}
        {data && data.symbol !== symbol && !error && <span className="muted">Carregando {symbol}…</span>}
        <span className="grow" />
        {data?.lines.map((l, i) => <span key={l.name} className="st-key muted"><i style={{ background: GUIDES[i] }} />{l.name}</span>)}
      </div>
      {error ? <p className="warn" role="alert">{error}</p> : <div className="st-chart" ref={box} />}
      {data && op && (
        <ol className="st-story">
          {op.steps.map((t, i) => <li key={i}><b className="st-step">{NUMBERS[i]}</b> <b>{day(t)}</b> {cap(def.steps[i]?.conds.map((c) => describeCond(c, i + 1)).join(' e ') ?? '')}</li>)}
          <li><b style={{ color: BUY }}>▲</b> <b>{day(op.entryTime)}</b> Comprou na abertura a {px(op.entryPrice)}{op.stop != null && `, com stop loss em ${px(op.stop)}`}{op.target != null && `${op.stop != null ? ' e' : ', com'} stop gain em ${px(op.target)}`}</li>
          <li><b className={op.retPct >= 0 ? 'gain' : 'loss'}>▼</b> <b>{day(op.exitTime)}</b> {op.reason === 'em aberto' ? 'Ainda estava comprado no fim do teste, a' : `Vendeu ${op.reason === 'stop' && def.exit.stopAt ? 'no fechamento, depois de tocar no stop loss,' : REASON[op.reason] ?? ''} a`} {px(op.exitPrice)}: <b className={op.retPct >= 0 ? 'gain' : 'loss'}>{pct(op.retPct)}</b> em {count(op.bars, 'candle', 'candles')}</li>
        </ol>)}
      {data && !data.ops.length && <p className="muted">Nenhuma operação neste papel.</p>}
      {data && tested != null && tested !== data.ops.length && <p className="muted">O teste teve {count(tested, 'operação', 'operações')} em {data.symbol}; com os candles guardados hoje são {data.ops.length}. Teste de novo para os dois baterem.</p>}
    </>
  );
}
