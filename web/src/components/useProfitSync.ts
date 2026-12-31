'use client';
import { useEffect, useState } from 'react';
import { symbolSync, type BridgeState, type SymbolSync } from '@/lib/rtd';

type Sync = { bridge: BridgeState; symbols: { symbol: string; refused: boolean }[] };

/** Como está a sincronia de cada papel com o Profit (lista de RTD dele), relida a cada 10 s. Fora da lista: null. */
export function useProfitSync(): (symbol: string) => SymbolSync | null {
  const [sync, setSync] = useState<Sync | null>(null);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await fetch('/api/bridge/symbols').catch(() => null);
      const body: Sync | null = r?.ok ? await r.json().catch(() => null) : null;
      if (!stop) setSync(body); // sem resposta, nada de destaque antigo: ele diria que está em sincronia sem saber
    };
    load();
    const t = setInterval(load, 10_000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  return (symbol) => {
    const mine = sync?.symbols.find((s) => s.symbol === symbol);
    return sync && mine ? symbolSync({ bridge: sync.bridge, listed: true, refused: mine.refused }) : null;
  };
}
