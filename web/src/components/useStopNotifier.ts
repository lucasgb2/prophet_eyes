'use client';
import { useCallback, useEffect, useState } from 'react';
import { beep } from './useSignalNotifier';
import { hitKey, hitOf, hitText, type Position } from '@/lib/portfolio';

const SEEN = 'prophet_stop_notified';

/**
 * Posições abertas com a cotação de agora, a cada minuto. Quando uma bate no stop, avisa no navegador (notificação + som),
 * uma vez por dia. Funciona com o app aberto; o Telegram (pelo worker) cobre o resto.
 */
export function useStopNotifier() {
  const [positions, setPositions] = useState<Position[] | null>(null);

  const reload = useCallback(async () => {
    const r = await fetch('/api/portfolio').catch(() => null);
    if (!r?.ok) return;
    const list: Position[] = await r.json();
    setPositions(list);
    let seen: string[] = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN) ?? '[]'); } catch {}
    const fresh = list.flatMap((p) => { const hit = hitOf(p); return hit && !seen.includes(hitKey(p, hit)) ? [{ p, hit }] : []; });
    if (!fresh.length) return;
    try { localStorage.setItem(SEEN, JSON.stringify([...seen, ...fresh.map((f) => hitKey(f.p, f.hit))].slice(-200))); } catch {}
    beep(fresh.some((f) => f.hit === 'loss') ? -1 : 1);
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    for (const f of fresh) { const t = hitText(f.p, f.hit); try { new Notification(t.title, { body: t.body, tag: hitKey(f.p, f.hit) }); } catch {} }
  }, []);

  useEffect(() => { reload(); const t = setInterval(reload, 60_000); return () => clearInterval(t); }, [reload]);

  return { positions, reload };
}
