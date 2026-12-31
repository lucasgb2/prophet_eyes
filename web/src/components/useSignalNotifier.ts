'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { latestSignals, signalBody, signalKey, signalTitle } from '@/lib/signal-watch';
import type { Candle, Timeframe } from '@/lib/types';

const SEEN = 'prophet_notified', EVERY_MS = 60_000;
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return d; } };

let ctx: AudioContext | null = null;
/** Aviso sonoro: dois tons subindo (compra) ou descendo (venda). Só toca depois de um clique do usuário (regra do navegador). */
export function beep(side: 1 | -1) {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime, freqs = side > 0 ? [660, 880] : [880, 660];
    freqs.forEach((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.22); g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.22 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.22 + 0.2);
      o.connect(g).connect(ctx!.destination); o.start(t0 + i * 0.22); o.stop(t0 + i * 0.22 + 0.21);
    });
  } catch {}
}

type Target = { market: string; symbol: string; timeframe: string } | undefined;

/**
 * Sino único: ligado, o navegador avisa (notificação + som) quando qualquer indicador der sinal no candle atual do papel
 * da aba ativa. Só funciona com o app aberto (o Telegram, pelo worker, cobre todas as abas); cada sinal avisa uma única vez.
 */
export function useSignalNotifier(target: Target, env: string, ready: boolean) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState('');
  const seen = useRef<Set<string>>(new Set());
  const [telegram, setTelegram] = useState(false);
  useEffect(() => {
    seen.current = new Set(read<string[]>(SEEN, []));
    fetch('/api/notify').then((r) => r.json()).then((b) => { setTelegram(!!b.telegram); setOn(!!b.on); }).catch(() => {});
  }, []);

  const toggle = useCallback(async () => {
    const next = !on;
    setOn(next); setNote('');
    fetch('/api/notify', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: next }) }).catch(() => {});
    if (!next) return;
    beep(1); // o clique libera o áudio; serve também de teste do som
    const blocked = 'Notificações bloqueadas no navegador: só o som será usado. Libere nas permissões do site.';
    if (typeof Notification === 'undefined') setNote('Este navegador não suporta notificações; só o som será usado.');
    else if (Notification.permission === 'default') setNote((await Notification.requestPermission()) === 'granted' ? '' : blocked);
    else if (Notification.permission === 'denied') setNote(blocked);
  }, [on]);

  const tgt = target && `${target.market}|${target.symbol}|${target.timeframe}`;
  useEffect(() => {
    if (!target || !ready || !on) return;
    let stop = false;
    const check = async () => {
      const r = await fetch(`/api/candles?market=${target.market}&symbol=${target.symbol}&tf=${target.timeframe}&env=${env}`).catch(() => null);
      if (stop || !r?.ok) return;
      const candles: Candle[] = await r.json();
      if (stop) return;
      const scope = `${env}|${target.market}|${target.symbol}|${target.timeframe}`;
      const fresh = latestSignals(candles, target.timeframe as Timeframe).filter((f) => !seen.current.has(signalKey(scope, f)));
      if (!fresh.length) return;
      for (const f of fresh) seen.current.add(signalKey(scope, f));
      try { localStorage.setItem(SEEN, JSON.stringify([...seen.current].slice(-500))); } catch {}
      beep(fresh[0].side);
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(signalTitle(target.symbol, target.timeframe, fresh), { body: signalBody(fresh), tag: signalKey(scope, fresh[0]) }); } catch {}
    };
    check(); const t = setInterval(check, EVERY_MS);
    return () => { stop = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tgt, env, ready, on]);

  return { on, toggle, note, telegram };
}
