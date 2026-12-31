'use client';
import { useEffect, useRef, useState } from 'react';

export type Line = { name: string; color: string };
type Row = { t: number; v: (number | null)[] };
const PAD = { top: 10, right: 12, bottom: 22, left: 46 };

/** Marcas redondas entre dois valores (1, 2, 2,5 ou 5 vezes uma potência de 10). */
function ticks(lo: number, hi: number, about: number): number[] {
  const raw = (hi - lo) / about || 1, pow = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, ...(pow >= 10 ? [2.5] : []), 5, 10].map((k) => k * pow).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}
const br = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', ...o });

/** Marcas do eixo do tempo: o começo de cada ano, ou datas espalhadas se o período é curto. */
function timeTicks(from: number, to: number, width: number): { t: number; label: string }[] {
  const y0 = new Date(from * 1000).getUTCFullYear(), y1 = new Date(to * 1000).getUTCFullYear();
  const years = Array.from({ length: y1 - y0 }, (_, i) => ({ t: Date.UTC(y0 + 1 + i, 0, 1, 12) / 1000, label: String(y0 + 1 + i) }));
  if (years.length >= 2) return years;
  const n = Math.max(2, Math.floor(width / 130));
  return Array.from({ length: n }, (_, i) => { const t = from + ((i + 0.5) / n) * (to - from); return { t, label: br(t, { day: '2-digit', month: '2-digit', year: '2-digit' }) }; });
}

/** Linhas no tempo, com uma escala só, legenda e a leitura de todas no ponto do cursor (mouse ou setas do teclado). */
export default function LineChart({ title, rows, lines, format, note, base = 0, height = 230 }: { title: string; rows: Row[]; lines: Line[]; format: (v: number) => string; note?: string; /** Linha de referência: o ponto de partida. */ base?: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (rows.length < 2) return null;

  const all = rows.flatMap((r) => r.v.filter((x): x is number => x != null)).concat(base);
  const lo = Math.min(...all), hi = Math.max(...all), t0 = rows[0].t, t1 = rows[rows.length - 1].t;
  const w = Math.max(0, width - PAD.left - PAD.right), h = height - PAD.top - PAD.bottom;
  const X = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * w, Y = (v: number) => PAD.top + h - ((v - lo) / (hi - lo || 1)) * h;
  const path = (k: number) => { let pen = 'M'; return rows.map((r) => { if (r.v[k] == null) { pen = 'M'; return ''; } const p = `${pen}${X(r.t).toFixed(1)},${Y(r.v[k]!).toFixed(1)}`; pen = 'L'; return p; }).join(''); };
  const nearest = (px: number) => { let best = 0; rows.forEach((r, i) => { if (Math.abs(X(r.t) - px) < Math.abs(X(rows[best].t) - px)) best = i; }); return best; };
  const move = (d: number) => setAt((i) => Math.min(rows.length - 1, Math.max(0, (i ?? rows.length - 1) + d)));
  const hit = at != null ? rows[at] : null, last = rows[rows.length - 1];

  return (
    <figure className="st-lines">
      <figcaption><b>{title}</b>
        <span className="st-keys">{lines.map((l, k) => <span key={l.name}><i style={{ background: l.color }} />{l.name} <b>{last.v[k] == null ? '—' : format(last.v[k]!)}</b></span>)}</span></figcaption>
      <div ref={box} style={{ height }} tabIndex={0} role="img" aria-label={`${title}. ${lines.map((l, k) => `${l.name}: ${last.v[k] == null ? 'sem dado' : format(last.v[k]!)}`).join('; ')}. Use as setas para ler cada ponto.`}
        onPointerMove={(e) => setAt(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1); } }}>
        {width > 0 && (
          <svg width={width} height={height} aria-hidden="true">
            {ticks(lo, hi, 4).map((v) => <g key={v}><line x1={PAD.left} x2={width - PAD.right} y1={Y(v)} y2={Y(v)} className="grid" /><text x={PAD.left - 6} y={Y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
            {timeTicks(t0, t1, w).map((x) => <text key={x.t} x={X(x.t)} y={height - 6} textAnchor="middle">{x.label}</text>)}
            <line x1={PAD.left} x2={width - PAD.right} y1={Y(base)} y2={Y(base)} className="axis" />
            {[...lines.keys()].reverse().map((k) => <path key={k} d={path(k)} fill="none" stroke={lines[k].color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {hit && <line x1={X(hit.t)} x2={X(hit.t)} y1={PAD.top} y2={PAD.top + h} className="cross" />}
            {hit && lines.map((l, k) => hit.v[k] != null && <circle key={k} cx={X(hit.t)} cy={Y(hit.v[k]!)} r={4} fill={l.color} className="ring" />)}
          </svg>)}
        {hit && (
          <div className="st-tip" style={X(hit.t) > width / 2 ? { right: width - X(hit.t) + 10 } : { left: X(hit.t) + 10 }}>
            <span className="muted">{br(hit.t, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
            {lines.map((l, k) => <span key={l.name}><i style={{ background: l.color }} /><b>{hit.v[k] == null ? '—' : format(hit.v[k]!)}</b> <span className="muted">{l.name}</span></span>)}
          </div>)}
      </div>
      {note && <small className="muted">{note}</small>}
    </figure>
  );
}
