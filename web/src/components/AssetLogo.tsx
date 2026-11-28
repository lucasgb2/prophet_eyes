'use client';
import { useState } from 'react';
import { splitPair, type MarketId } from '@/lib/markets';

const COLORS = ['#2f81f7', '#8957e5', '#bf4b8a', '#d1622b', '#2da44e', '#1b7c83', '#9e6a03', '#c93c37'];
// ícones públicos: ações pela brapi, criptomoedas por uma coleção aberta (cryptocurrency-icons)
const url = (market: MarketId, symbol: string) => market === 'b3'
  ? `https://icons.brapi.dev/icons/${encodeURIComponent(symbol)}.svg`
  : `https://cdn.jsdelivr.net/npm/cryptocurrency-icons@0.18.1/svg/color/${encodeURIComponent(splitPair(symbol).base.toLowerCase())}.svg`;

/** Logo do papel; sem logo (ou sem internet), a primeira letra num selo colorido. */
export default function AssetLogo({ market, symbol }: { market: MarketId; symbol: string }) {
  const src = url(market, symbol);
  const [failed, setFailed] = useState('');
  if (failed !== src)
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="assetlogo" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
  const color = COLORS[[...symbol].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  return <span className="assetlogo letter" style={{ background: color }} aria-hidden="true">{symbol.replace('^', '')[0]}</span>;
}
