'use client';
import { useEffect, useRef, useState } from 'react';
import { MARKETS, validSymbol, type MarketId } from '@/lib/markets';

/** profit: está na lista de RTD do Profit (ok), ou está mas ele recusou (refused). */
type Asset = { symbol: string; name: string; profit?: 'ok' | 'refused' | null };

export default function SymbolInput({ symbol, market = 'b3', env = 'production', onSelect }: { symbol: string; market?: MarketId; env?: string; onSelect: (s: string) => void }) {
  const [text, setText] = useState(symbol);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Asset[]>([]);
  const [hi, setHi] = useState(0);
  const seq = useRef(0);
  const itemsFor = useRef<string | null>(null); // consulta a que `items` corresponde

  useEffect(() => setText(symbol), [symbol]);

  // Ao focar mostra os papéis mais comuns; ao digitar filtra por código ou nome da empresa.
  useEffect(() => {
    if (!open) return;
    const id = ++seq.current;
    const q = text === symbol ? '' : text.trim();
    const t = setTimeout(async () => {
      const r = await fetch(`/api/assets?market=${market}&env=${env}&q=${encodeURIComponent(q)}`);
      if (r.ok && id === seq.current) { const list = await r.json(); if (id === seq.current) { itemsFor.current = q; setItems(list); setHi(0); } }
    }, 150);
    return () => clearTimeout(t);
  }, [text, open, symbol, market, env]);

  const pick = (s: string) => { const v = s.toUpperCase(); setOpen(false); if (validSymbol(market, v)) onSelect(v); else setText(symbol); };

  return (
    <div className="combo">
      <input value={text} placeholder={MARKETS[market].placeholder} aria-label="Ativo" style={{ width: 150 }} autoComplete="off"
        onFocus={(e) => { e.target.select(); setOpen(true); }}
        onBlur={() => setTimeout(() => { setOpen(false); setText(symbol); }, 120)}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') {
            e.preventDefault();
            // a lista só vale se for da consulta atual; senão (digitou e deu Enter antes da busca terminar) usa o texto digitado
            const fresh = itemsFor.current === (text === symbol ? '' : text.trim());
            pick((fresh ? items[hi]?.symbol : undefined) ?? text);
          }
          else if (e.key === 'Escape') { setOpen(false); setText(symbol); }
        }} />
      {open && items.length > 0 && (
        <ul className="combo-list">
          {items.map((a, i) => (
            <li key={a.symbol} className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); pick(a.symbol); }}>
              <span className="combo-name"><b>{a.symbol}</b><span className="muted"> {a.name}</span></span>
              {a.profit && <span className={`srctag ${a.profit === 'ok' ? 'profit' : 'refused'}`} title={a.profit === 'ok' ? 'Está na lista de RTD do Profit: cotação em tempo real' : 'Está na lista de RTD do Profit, mas ele ainda não carregou este papel: abra-o no Profit'}>Profit</span>}
            </li>))}
        </ul>
      )}
    </div>
  );
}
