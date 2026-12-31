'use client';
import { useEffect, useRef, useState } from 'react';
import { createChart, type SeriesMarker, type UTCTimestamp } from 'lightweight-charts';
import { crosshairLabel, isIntraday, tickLabel } from '@/lib/chart-time';
import { pricePrecision } from '@/lib/markets';
import type { Robot } from '@/lib/robot';
import { operations } from '@/lib/robot-chart';
import type { Candle } from '@/lib/types';

const GAIN = '#26a69a', LOSS = '#ef5350', BUY = '#2f81f7';
const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2).replace('.', ',')}%`;

/** Candles guardados com cada operação do robô: seta na entrada e na saída, ligadas por um tracejado. */
export default function RobotChart({ id }: { id: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<{ robot: Robot; candles: Candle[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stale = false;
    (async () => {
      const r = await fetch(`/api/robots/candles?id=${id}`).catch(() => null);
      const body = await r?.json().catch(() => null);
      if (stale) return;
      if (r?.ok) setData(body); else setError(body?.error ?? 'não foi possível carregar');
    })();
    return () => { stale = true; };
  }, [id]);

  useEffect(() => {
    if (!ref.current || !data?.candles.length) return;
    const { robot, candles } = data;
    const times = candles.map((c) => c.time);
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { color: '#161b22' }, textColor: '#8b949e' },
      grid: { vertLines: { color: '#222a34' }, horzLines: { color: '#222a34' } },
      ...(isIntraday(times)
        ? { timeScale: { timeVisible: true, tickMarkFormatter: (time: unknown, type: number) => tickLabel(time as number, type) }, localization: { timeFormatter: (time: unknown) => crosshairLabel(time as number) } }
        : { timeScale: { timeVisible: false } }),
    });
    const main = chart.addCandlestickSeries({ upColor: GAIN, downColor: LOSS, borderVisible: false, wickUpColor: GAIN, wickDownColor: LOSS });
    const prec = pricePrecision(robot.market, candles[candles.length - 1].close);
    main.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 10 ** -prec } });
    main.setData(candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));

    const ops = operations(robot, times);
    const marks: SeriesMarker<UTCTimestamp>[] = [];
    for (const o of ops) {
      const color = (o.pct ?? 0) >= 0 ? GAIN : LOSS;
      marks.push({ time: o.entry.time as UTCTimestamp, position: 'belowBar', shape: 'arrowUp', color: BUY, text: o.open ? `Compra (aberta ${pct(o.pct!)})` : 'Compra' });
      if (!o.open) marks.push({ time: o.exit.time as UTCTimestamp, position: 'aboveBar', shape: 'arrowDown', color, text: pct(o.pct!) });
      // entrada e saída no mesmo candle não formam linha: ficam só as setas
      if (o.exit.time > o.entry.time) {
        chart.addLineSeries({ color, lineWidth: 2, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
          .setData([{ time: o.entry.time as UTCTimestamp, value: o.entry.price }, { time: o.exit.time as UTCTimestamp, value: o.exit.price }]);
      }
    }
    main.setMarkers(marks.sort((a, b) => (a.time as number) - (b.time as number)));
    const held = robot.state.position; // robô de estratégia comprado: onde ele sai
    if (held?.stop != null) main.createPriceLine({ price: held.stop, color: LOSS, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'stop loss' });
    if (held?.target != null) main.createPriceLine({ price: held.target, color: GAIN, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'stop gain' });
    // abre na região das operações; sem nenhuma, nos candles mais recentes
    const end = times.length - 1, first = ops.length ? times.indexOf(ops[0].entry.time) : end - 120;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, Math.min(first - 10, end - 60)), to: end + 3 });
    return () => chart.remove();
  }, [data]);

  if (error) return <p className="warn" role="alert">{error}</p>;
  if (!data) return <p className="muted">Carregando…</p>;
  if (!data.candles.length) return <p className="muted">Não há candles guardados para este robô.</p>;
  const n = data.robot.state.trades.length, open = !!data.robot.state.position;
  return (
    <>
      <p className="muted">
        {n || open ? `${n} ${n === 1 ? 'operação encerrada' : 'operações encerradas'}${open ? ' e 1 em aberto' : ''}. ` : 'Ainda sem operações: as setas aparecem quando o robô comprar. '}
        <span style={{ color: BUY }}>▲</span> compra · <span>▼</span> venda, com o resultado · tracejado <span style={{ color: GAIN }}>verde</span> = ganho, <span style={{ color: LOSS }}>vermelho</span> = perda. Gráfico dos candles guardados no app; role para aproximar.
      </p>
      <div className="robotchart" ref={ref} />
    </>
  );
}
