'use client';
import { useEffect, useState } from 'react';
import { INDICATORS } from '@/lib/indicators';
import type { ScanSignal } from '@/lib/scan';
import type { ScanResult } from '@/lib/scan-store';
import type { ToolCtx } from './registry';

const color = (n: number) => (n >= 0 ? '#26a69a' : '#ef5350');
const num = (n: number, d = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (n: number, d = 2) => `${n > 0 ? '+' : ''}${num(n, d)}`;
const millions = (n: number) => `${num(n / 1e6, n < 1e7 ? 1 : 0)} mi`;
const day = (t: number) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

function Tag({ s }: { s: ScanSignal }) {
  const detail = s.side > 0
    ? s.edgePct == null ? 'poucas compras no histórico' : `vantagem ${signed(s.edgePct)} p.p. em ${s.buys} compras${s.stable ? '' : ', instável'}`
    : s.fallRate == null ? 'poucas vendas no histórico' : `caiu depois em ${num(s.fallRate * 100, 0)}% (um dia qualquer: ${num(s.baseFallRate! * 100, 0)}%)`;
  return (
    <div><b>{INDICATORS[s.id]?.label ?? s.id}</b>{' '}
      <span className="muted">{detail}</span></div>
  );
}

export default function ScanPanel({ ctx }: { ctx: ToolCtx }) {
  const [data, setData] = useState<ScanResult | null>(null);
  const [error, setError] = useState('');
  const [side, setSide] = useState<1 | -1>(1);
  const [min, setMin] = useState(1e7);
  const [onlyEdge, setOnlyEdge] = useState(true);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await fetch('/api/scan').catch(() => null);
      if (stop) return;
      if (r?.ok) { setData(await r.json()); setError(''); } else setError('não foi possível ler a varredura');
    };
    load(); const t = setInterval(load, 15_000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  const edge = side > 0 && onlyEdge;
  const list = (data?.items ?? []).flatMap((i) => {
    const signals = i.signals.filter((s) => s.side === side && (!edge || (s.edgePct ?? 0) > 0)).sort((a, b) => (b.edgePct ?? -99) - (a.edgePct ?? -99));
    return i.avgFinancial >= min && signals.length ? [{ ...i, signals }] : [];
  }).sort((a, b) => (side > 0 ? (b.signals[0].edgePct ?? -99) - (a.signals[0].edgePct ?? -99) : b.avgFinancial - a.avgFinancial));

  return (
    <div className="stack">
      <p className="muted">Ações da B3 que deram sinal no <b>último pregão fechado</b>, pelo gráfico diário. Serve para saber o que olhar; <b>não é recomendação</b>.</p>
      <div className="robotform">
        <label className="field">Sinal<select value={side} onChange={(e) => setSide(Number(e.target.value) as 1 | -1)}><option value={1}>Compra</option><option value={-1}>Venda</option></select></label>
        <label className="field">Negociação média por dia<select value={min} onChange={(e) => setMin(Number(e.target.value))}>
          {[1e6, 1e7, 5e7, 2e8].map((v) => <option key={v} value={v}>a partir de R$ {num(v / 1e6, 0)} mi</option>)}
        </select></label>
        {side > 0 && <label className="check"><input type="checkbox" checked={onlyEdge} onChange={(e) => setOnlyEdge(e.target.checked)} /> Só os que superaram a régua neste papel</label>}
      </div>
      {error && <p className="warn" role="alert">{error}</p>}
      {data?.status && <p role="status">Aguarde: {data.status}…</p>}
      {!data ? <span className="muted">Carregando…</span> : data.day == null ? (!data.status && <span className="muted">A primeira carga ainda não começou. O worker faz isso sozinho em alguns minutos.</span>) : (
        <>
          <p><b>Pregão de {day(data.day)}</b>: {list.length} papéis neste filtro, de {data.scanned} analisados.</p>
          {!!list.length && (
            <table><thead><tr><th>Papel</th><th>Fechamento</th><th>No dia</th><th>Negociado/dia</th><th>Sinais</th></tr></thead>
              <tbody>{list.map((i) => (
                <tr key={i.symbol}>
                  <td><button className="link" title="Abrir no gráfico" onClick={() => ctx.onOpen?.(i.symbol)}>{i.symbol}</button></td>
                  <td>{num(i.close)}</td>
                  <td style={{ color: color(i.changePct ?? 0) }}>{i.changePct == null ? '—' : `${signed(i.changePct)}%`}</td>
                  <td>{millions(i.avgFinancial)}</td>
                  <td>{i.signals.map((s) => <Tag key={s.id} s={s} />)}</td>
                </tr>))}</tbody>
            </table>)}
        </>
      )}
      <p className="muted">“Vantagem” é o mesmo número do ranking (5 pregões, comparado com comprar em um dia qualquer), medido neste papel. São centenas de papéis e vários indicadores: muitos números bons aparecem por sorte. Dividendos não são ajustados e podem gerar sinal de venda falso. Preços oficiais da B3, só ações e units. O VWAP fica de fora porque não faz sentido no diário.</p>
    </div>
  );
}
