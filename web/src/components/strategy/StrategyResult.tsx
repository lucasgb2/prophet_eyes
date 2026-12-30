'use client';
import type { StrategyTest, Verdict } from '@/lib/strategy-test';

const BR = (n: number, d = 2) => n.toFixed(d).replace('.', ',');
const pct = (n: number | null, d = 2) => (n == null ? '—' : `${n > 0 ? '+' : ''}${BR(n, d)}%`);
const pp = (n: number | null, d = 2) => (n == null ? '—' : `${n > 0 ? '+' : ''}${BR(n, d)} p.p.`);
const dmy = (t: number | null) => (t == null ? '—' : new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/'));
const color = (n: number | null) => (n == null ? undefined : n >= 0 ? '#26a69a' : '#ef5350');
const Val = ({ n, d, p = false }: { n: number | null; d?: number; p?: boolean }) => <span style={{ color: color(n) }}>{p ? pp(n, d) : pct(n, d)}</span>;

export const VERDICT_TEXT: Record<Verdict, string> = { aprovada: 'Aprovada', reprovada: 'Reprovada', inconclusiva: 'Inconclusiva' };
const VERDICT_ICON: Record<Verdict, string> = { aprovada: '✅', reprovada: '❌', inconclusiva: '⚠️' };
export const VerdictBadge = ({ v }: { v: Verdict }) => <span className={`verdict ${v}`}>{VERDICT_ICON[v]} {VERDICT_TEXT[v]}</span>;

/** Resultado (comparar o papel, o BOVA11 e o comprar-e-segurar) em curvas que partem de 100. */
function Curves({ r }: { r: StrategyTest }) {
  const rows = r.series;
  if (rows.length < 2) return null;
  const lines = [
    { key: 's', name: 'Estratégia', color: '#58a6ff' }, { key: 'h', name: `${r.symbol ?? 'Papel'} comprado e segurado`, color: '#8b949e' },
    ...(rows.every((x) => x.b != null) ? [{ key: 'b', name: 'BOVA11 comprado e segurado', color: '#e3b341' }] : []),
  ] as const;
  const val = (x: (typeof rows)[number], k: string) => (x[k as 's' | 'h' | 'b'] ?? 1) * 100;
  const all = rows.flatMap((x) => lines.map((l) => val(x, l.key)));
  const lo = Math.min(...all), hi = Math.max(...all), W = 640, H = 170, pad = 4;
  const X = (i: number) => pad + (i / (rows.length - 1)) * (W - 2 * pad), Y = (v: number) => H - pad - ((v - lo) / (hi - lo || 1)) * (H - 2 * pad);
  return (
    <figure className="curves">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Curvas de resultado, partindo de 100">
        <line x1={pad} x2={W - pad} y1={Y(100)} y2={Y(100)} stroke="#30363d" strokeDasharray="3 3" />
        {lines.map((l) => <polyline key={l.key} fill="none" stroke={l.color} strokeWidth={1.6} points={rows.map((x, i) => `${X(i).toFixed(1)},${Y(val(x, l.key)).toFixed(1)}`).join(' ')} />)}
      </svg>
      <figcaption className="muted">
        {lines.map((l) => <span key={l.key} className="legend"><i style={{ background: l.color }} />{l.name} ({BR(val(rows.at(-1)!, l.key), 0)})</span>)}
        <span> · de {dmy(rows[0].t)} a {dmy(rows.at(-1)!.t)}, partindo de 100</span>
      </figcaption>
    </figure>
  );
}

/** Resultado de um teste no histórico: veredito, critérios, comparações e as operações. */
export default function StrategyResult({ r, variations, current = true }: { r: StrategyTest; variations?: number; current?: boolean }) {
  const where = r.mode === 'universe' ? `ações líquidas da B3, diário, ${r.papers} papéis` : `${r.symbol} em ${r.timeframe}`;
  return (
    <div className="stack">
      <div>
        <p><VerdictBadge v={r.verdict} /> <b>{where}</b>, de {dmy(r.from)} a {dmy(r.to)}: <b>{r.n}</b> operações{r.verdict === 'inconclusiva' ? ` (precisa de ${r.minTrades} ou mais para julgar)` : ''}.</p>
        {!current && <p className="warn">Este teste é de uma versão antiga da estratégia.</p>}
        <ul className="criteria">{r.criteria.map((c) => <li key={c.id}>{c.ok ? '✅' : '❌'} {c.label}<span className="muted"> — {c.detail}</span></li>)}</ul>
        {variations != null && <p className="muted">Variações já testadas por você: <b>{variations}</b>. Quanto mais variações, maior a chance de uma passar por sorte.</p>}
      </div>

      <table>
        <thead><tr><th>Operações</th><th>Com ganho</th><th>Média líquida</th><th>Mediana</th><th>Ganho médio / perda média</th><th>Fator de lucro</th>{r.mode === 'symbol' && <><th>Resultado total</th><th>Maior queda</th><th>Tempo posicionado</th></>}</tr></thead>
        <tbody><tr>
          <td>{r.n}</td><td>{r.winRate == null ? '—' : `${BR(r.winRate * 100, 0)}%`}</td><td><Val n={r.meanPct} /></td><td><Val n={r.medianPct} /></td>
          <td>{r.payoff == null ? '—' : `${BR(r.payoff)}×`}</td><td>{r.profitFactor == null ? '—' : BR(r.profitFactor)}</td>
          {r.mode === 'symbol' && <><td><Val n={r.totalReturnPct} /></td><td>{r.maxDrawdownPct == null ? '—' : `-${BR(r.maxDrawdownPct, 1)}%`}</td><td>{r.exposurePct == null ? '—' : `${BR(r.exposurePct, 0)}%`}</td></>}
        </tr></tbody>
      </table>

      <table>
        <thead><tr><th>Comparação</th><th>Valor</th><th>O que diz</th></tr></thead>
        <tbody>
          <tr><td>Régua do papel</td><td><Val n={r.ruler.edgePct} p /></td>
            <td className="muted">vantagem por operação sobre entrar em qualquer dia com a mesma saída (média da régua {pct(r.ruler.meanPct)}); intervalo de 95%: {r.ruler.ciLow == null ? '—' : `${pp(r.ruler.ciLow)} a ${pp(r.ruler.ciHigh)}`}</td></tr>
          {r.bova && <tr><td>BOVA11 nas mesmas datas</td><td><Val n={r.bova.edgePct} p /></td>
            <td className="muted">vantagem por operação sobre ter comprado BOVA11 na mesma entrada e saído na mesma saída ({r.bova.trades} operações). BOVA11 comprado e segurado no período: {pct(r.bova.holdPct)}{r.buyHoldPct != null ? `; ${r.symbol}: ${pct(r.buyHoldPct)}` : ''}</td></tr>}
          <tr><td>Preços embaralhados</td><td>{r.placebo.beats == null ? '—' : `${BR(r.placebo.beats * 100, 0)}%`}</td>
            <td className="muted">dos {r.placebo.runs} sorteios que a média real superou (média dos sorteios {pct(r.placebo.meanPct)}). Perto de 100% = o resultado não vem do acaso da ordem dos preços.</td></tr>
        </tbody>
      </table>

      <Curves r={r} />

      {r.trades.length > 0 && (
        <details>
          <summary>Operações{r.n > r.trades.length ? ` (as últimas ${r.trades.length} de ${r.n})` : ` (${r.n})`}</summary>
          <div className="scrollx"><table>
            <thead><tr><th>Entrada</th><th>Saída</th>{r.mode === 'universe' && <th>Papel</th>}<th>Preço de entrada</th><th>Preço de saída</th><th>Resultado</th><th>Vantagem s/ régua</th>{r.bova && <th>BOVA11</th>}<th>Saída por</th></tr></thead>
            <tbody>{[...r.trades].reverse().map((t, i) => (
              <tr key={i}><td>{dmy(t.entryTime)}</td><td>{dmy(t.exitTime)}</td>{r.mode === 'universe' && <td>{t.symbol}</td>}<td>{BR(t.entryPrice)}</td><td>{BR(t.exitPrice)}</td>
                <td><Val n={t.retPct} /></td><td><Val n={t.edgePct} p /></td>{r.bova && <td>{pct(t.bovaPct)}</td>}<td className="muted">{t.reason}</td></tr>))}
            </tbody></table></div>
        </details>)}

      <p className="muted">Sinal no fechamento do candle, compra na abertura seguinte, custo de 0,2% por operação (ida e volta), uma posição por papel. Os critérios foram fixados antes do primeiro teste (estudo/estrategia/criterios.md).
        {r.mode === 'symbol' ? ' Aprovada em um papel não vale para os outros.' : ' O período já era conhecido por quem criou a regra: a prova mais honesta é o aviso funcionando daqui para a frente.'} Nada disso é recomendação.</p>
    </div>
  );
}
