'use client';
import { useEffect, useState } from 'react';
import type { HistoryStatus } from '@/lib/history-status';

const POLL_MS = 15_000; // só enquanto a base ainda está sendo carregada
const date = (t: number, o: Intl.DateTimeFormatOptions = {}) => new Date(t * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', month: '2-digit', year: 'numeric', ...o });
const full = (t: number) => date(t, { day: '2-digit' });
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

type Props = {
  symbol: string;
  /** A barra já diz até quando há candles. */
  late: boolean;
  /** Recarrega o gráfico, depois que o histórico terminou de chegar. */
  onReload: () => void;
  onSymbol: (symbol: string) => void;
};

/** O que há do diário oficial da B3 para o papel aberto: desde quando, se ainda está chegando e se ele mudou de código. */
export default function HistoryBadge({ symbol, late, onReload, onSymbol }: Props) {
  const [s, setS] = useState<HistoryStatus | null>(null);
  const [fresh, setFresh] = useState(false); // terminou com esta tela aberta: o gráfico ainda é o de antes

  useEffect(() => {
    setS(null); setFresh(false);
    let stop = false, loading = false, timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const r = await fetch(`/api/history?symbol=${encodeURIComponent(symbol)}`).catch(() => null);
      const got: HistoryStatus | null = r?.ok ? await r.json().catch(() => null) : null;
      if (stop) return;
      if (got) {
        setS(got);
        if (loading && got.state === 'done') setFresh(true);
        loading = got.state === 'loading';
      }
      if (!got || loading) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, [symbol]);

  if (!s || s.state === 'off') return null;
  if (s.now) return (
    <span className="histstatus moved" role="status" title={`O código mudou${s.changed ? ` em ${full(s.changed)}` : ''}. O diário já junta os dois códigos; nos outros timeframes, use o novo.`}>
      {symbol} agora é {s.now} <button onClick={() => onSymbol(s.now!)}>Abrir {s.now}</button>
    </span>);
  if (fresh) return (
    <span className="histstatus ok" role="status">
      Histórico completo <button onClick={() => { setFresh(false); onReload(); }}>Atualizar gráfico</button>
    </span>);
  if (s.state === 'loading') return <span className="histstatus loading" role="status" title="Os arquivos oficiais são baixados uma vez só, do ano mais novo ao mais antigo. O app funciona normalmente enquanto isso.">{cap(s.detail ?? 'histórico da B3 na fila para carregar')}…</span>;
  if (s.state === 'empty') return <span className="histstatus muted" role="status" title="O Prophet guarda ações, units, ETFs, FIIs, Fiagros e BDRs. Este código não está entre eles: estreou hoje, é um direito de subscrição ou está errado.">Papel não encontrado nos arquivos da B3</span>;
  return (
    <span className="histstatus muted" role="status" title="Diário oficial da B3, ajustado por desdobramentos e grupamentos.">
      Diário desde {date(s.since!)}{s.before?.length ? `, com o tempo de ${s.before.join(' e ')}` : ''}{s.last && !late ? ` · último negócio em ${full(s.last)}` : ''}
    </span>);
}
