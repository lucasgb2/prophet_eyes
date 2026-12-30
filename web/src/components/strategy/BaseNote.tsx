'use client';
import type { Base, Checked, Data } from './api';
import { usesVolume } from '@/lib/strategy';
import { chartName, paperBasis, universeBasis, type Basis } from '@/lib/strategy-text';
import type { StrategyRow, TestSummary } from '@/lib/strategy-store';
import { PERIOD_S } from '@/lib/next-candle';
import type { Timeframe } from '@/lib/types';

const ICON = { ok: '📊', warn: '⚠️', bad: '⛔' };

/** Em destaque: em que timeframe, papéis e período os números se apoiam, e o aviso quando não há dados para o backtest. */
export default function BaseNote({ base, data, span = null, tests, strategies, onBase, redo }: {
  base: Base; /** Histórico do papel (usePaperData). */ data: Checked | null; /** Período do diário da B3. */ span?: Data['span'];
  /** Testes na tela. */ tests: TestSummary[]; strategies: StrategyRow[]; onBase: (b: Base) => void;
  /** Testes feitos com menos história do que há agora. */ redo?: { count: number; busy: boolean; run: () => void };
}) {
  const b: Basis = base.mode === 'universe' ? universeBasis(tests, span)
    : data ? paperBasis(base.symbol, base.timeframe, data, strategies.filter((s) => usesVolume(s.def)).map((s) => s.name))
      : { tone: 'ok', title: `Só ${base.symbol} no ${chartName(base.timeframe)}`, lines: ['Conferindo o histórico…'] };
  // saída para quando falta histórico: os timeframes que costumam ter mais
  const more: Timeframe[] = b.tone === 'ok' || data?.level === 'ended' ? [] : [...(PERIOD_S[base.timeframe] < PERIOD_S['60m'] ? ['60m' as const] : []), ...(base.timeframe === '1d' ? [] : ['1d' as const])];
  const now = base.mode === 'symbol' ? data?.now : undefined;
  return (
    <section className={`st-basis tone-${b.tone}`} role={b.tone === 'ok' ? 'note' : 'alert'}>
      <h4><span aria-hidden="true">{ICON[b.tone]}</span> {b.title}</h4>
      {b.lines.map((l) => <p key={l}>{l}</p>)}
      {b.detail && <details className="muted"><summary>O que as fontes responderam</summary><p>{b.detail}</p></details>}
      {(now || more.length > 0) && <div className="st-bar">
        {now && <button onClick={() => onBase({ ...base, symbol: now })}>Usar {now}</button>}
        {more.length > 0 && <><span className="muted">Costuma ter mais histórico:</span>{more.map((tf) => <button key={tf} onClick={() => onBase({ ...base, timeframe: tf })}>Usar {tf}</button>)}</>}</div>}
      {redo && redo.count > 0 && <div className="st-bar"><button disabled={redo.busy} onClick={redo.run}>Testar {redo.count === 1 ? 'essa' : `as ${redo.count}`} de novo, no histórico inteiro</button></div>}
    </section>
  );
}
