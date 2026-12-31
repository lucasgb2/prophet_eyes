'use client';
import { useEffect, useRef, useState } from 'react';
import type { MarketId } from '@/lib/markets';
import { MODES, type SourceMode, type SourceStatus } from '@/lib/sources';
import { describeCandles, describePrice, type CandlesInput, type Line, type PriceInput } from '@/lib/status-line';

type Props = {
  mode: SourceMode; onMode: (m: SourceMode) => void;
  market: MarketId | null;
  /** Só a aba de gráfico tem preço e candles para descrever; nas outras a barra mostra só a origem e as fontes. */
  showChart: boolean;
  price: Omit<PriceInput, 'nowS' | 'mode' | 'market'>;
  candles: Omit<CandlesInput, 'nowS' | 'mode' | 'market'>;
};

const Chip = ({ line, name }: { line: Line; name: string }) => (
  <span className={`sb-chip ${line.level}`} title={line.title} role={line.level === 'error' ? 'alert' : undefined} data-chip={name}>
    <i className={`dot ${line.level}`} aria-hidden />{line.text}
  </span>
);

/** Barra de status: escolhe de onde vêm os dados, mostra de onde estão vindo e quando alguma fonte falha. */
export default function StatusBar({ mode, onMode, market, showChart, price, candles }: Props) {
  const [nowS, setNowS] = useState(() => Date.now() / 1000);
  const [sources, setSources] = useState<SourceStatus[] | null>(null);
  const [sourcesErr, setSourcesErr] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);
  const binance = market === 'binance';

  useEffect(() => { const t = setInterval(() => setNowS(Date.now() / 1000), 2000); return () => clearInterval(t); }, []);

  // O que cada fonte tem sido: lido a cada 15 s e logo depois de uma falha ou troca de fonte aparecer na barra
  const trigger = `${market}|${mode}|${price.fail?.error ?? ''}|${price.quote?.source ?? ''}|${candles.fail?.error ?? ''}|${candles.info?.source ?? ''}`;
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`/api/sources?market=${market ?? 'b3'}`);
        const body = await r.json().catch(() => ({}));
        if (stop) return;
        if (r.ok) { setSources(body.sources); setSourcesErr(''); } else setSourcesErr(body.error ?? `erro ${r.status}`);
      } catch { if (!stop) setSourcesErr('sem conexão com o Prophet'); }
    };
    load();
    const t = setInterval(load, 15_000);
    return () => { stop = true; clearInterval(t); };
  }, [trigger]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const used = (id: string) => binance ? id === 'binance' : mode === 'auto' || (mode === 'profit' ? id === 'profit' : id !== 'profit');
  const m = market ?? 'b3';

  return (
    <footer className="statusbar" ref={box} aria-label="Origem dos dados">
      <span className="sb-group">
        <span className="muted" title="De onde o gráfico, o preço e os indicadores tiram os dados">Origem dos dados</span>
        <span className="seg" role="group" aria-label="Origem dos dados">
          {MODES.map((x) => (
            <button key={x.id} className={x.id === mode ? 'on' : ''} aria-pressed={x.id === mode} disabled={binance}
              title={binance ? 'A Binance tem uma única fonte' : x.hint} onClick={() => onMode(x.id)}>{x.label}</button>))}
        </span>
        {binance && <span className="muted">Binance: fonte única</span>}
      </span>
      {showChart && (
        <>
          <Chip name="price" line={describePrice({ ...price, market: m, mode, nowS })} />
          <Chip name="candles" line={describeCandles({ ...candles, market: m, mode, nowS })} />
        </>)}
      <span className="grow" />
      <button className="sb-sources" aria-expanded={open} title="Estado de cada fonte de dados" onClick={() => setOpen(!open)}>
        {sources
          ? sources.map((s) => <span key={s.id} className={`sb-src${used(s.id) ? '' : ' unused'}`}><i className={`dot ${s.state}`} aria-hidden />{s.label}</span>)
          : sourcesErr ? <span className="sb-src"><i className="dot error" aria-hidden />estado das fontes indisponível</span> : <span className="muted">fontes…</span>}
      </button>
      {open && (
        <div className="sb-panel" role="dialog" aria-label="Fontes de dados">
          <b>Fontes de dados</b>
          <p className="muted">{binance ? 'Binance: preço e candles vêm da própria Binance (websocket, com consulta à API pública como reserva).' : MODES.find((x) => x.id === mode)!.hint}</p>
          {sourcesErr && <p className="sb-bad">Não deu para ler o estado das fontes: {sourcesErr}</p>}
          <table>
            <tbody>
              {(sources ?? []).map((s) => (
                <tr key={s.id} className={used(s.id) ? '' : 'unused'}>
                  <td><i className={`dot ${s.state}`} aria-hidden /> <b>{s.label}</b>{!used(s.id) && <span className="muted"> (não usada neste modo)</span>}</td>
                  <td>{s.detail}<div className="muted">{s.role}</div></td>
                </tr>))}
            </tbody>
          </table>
          <p className="muted">Verde: respondeu há pouco. Vermelho: a última tentativa falhou. Cinza: sem consulta recente, não dá para afirmar. Robôs, alertas e o Telegram usam sempre o modo Automático.</p>
        </div>)}
    </footer>
  );
}
