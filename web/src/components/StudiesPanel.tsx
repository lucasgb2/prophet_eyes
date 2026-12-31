'use client';
import { useEffect, useState } from 'react';
import SymbolInput from './SymbolInput';
import type { OpeningResult, Stat } from '@/lib/opening';
import { parseNum } from '@/lib/risk';
import { KINDS, KIND_LABEL, VERDICT_LABEL, type Verdict } from '@/lib/data-check';
import force from '@/lib/forca-resultado.json';

const color = (n: number) => (n >= 0 ? '#26a69a' : '#ef5350');
const pct = (n: number, d = 2) => `${n > 0 ? '+' : ''}${(n * 100).toFixed(d).replace('.', ',')}%`;
const share = (n: number) => `${(n * 100).toFixed(0)}%`;
const day = (s: string) => s.split('-').reverse().join('/');
const Value = ({ n, d }: { n: number; d?: number }) => <span style={{ color: color(n) }}>{pct(n, d)}</span>;

const verdict = (s: Stat) => (s.low > 0 ? 'ganhou com folga na amostra' : s.high < 0 ? 'perdeu' : 'não dá para separar de zero');

function Opening() {
  const [symbol, setSymbol] = useState('PETR4');
  const [tf, setTf] = useState('15m');
  const [n, setN] = useState('6');
  const [cost, setCost] = useState('0,10');
  const [src, setSrc] = useState<'yfinance' | 'profit'>('yfinance');
  const [data, setData] = useState<{ key: string; result?: OpeningResult; error?: string } | null>(null);
  const key = `symbol=${symbol}&tf=${tf}&n=${parseNum(n)}&cost=${parseNum(cost)}&src=${src}`;

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => { // espera terminar de digitar
      const r = await fetch(`/api/study/opening?${key}`).catch(() => null);
      const body = await r?.json().catch(() => null);
      if (!stale) setData(r?.ok ? { key, result: body } : { key, error: body?.error ?? 'não foi possível calcular' });
    }, 400);
    return () => { stale = true; clearTimeout(timer); };
  }, [key]);
  const now = data?.key === key ? data : null, res = now?.result;
  const rows: [string, Stat | null][] = res ? [['Comprar na abertura', res.buy], ['Vender na abertura', res.sell], ['Seguir o 1º candle', res.follow]] : [];

  return (
    <section>
      <h4>Abertura do pregão</h4>
      <p className="muted">Entrar no preço de abertura e sair no fechamento do enésimo candle, todo dia. “Seguir o 1º candle” espera o primeiro fechar e entra na direção dele.</p>
      <div className="robotform">
        <div className="field">Papel<SymbolInput symbol={symbol} market="b3" onSelect={setSymbol} /></div>
        <label className="field">Candle<select value={tf} onChange={(e) => setTf(e.target.value)}>{['5m', '15m', '30m', '60m'].map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="field">Sair no candle nº<input inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} /></label>
        <label className="field">Custo por operação % (ida e volta)<input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        <label className="field">Dados<select value={src} onChange={(e) => setSrc(e.target.value as 'yfinance' | 'profit')}>
          <option value="yfinance">Yahoo (últimos 60 dias)</option><option value="profit">Gravados do Profit</option></select></label>
      </div>
      {!now && <p className="muted">Calculando…</p>}
      {now?.error && <p className="warn" role="alert">{now.error}</p>}
      {res && (
        <>
          <p>{res.days} pregões, de {day(res.from)} a {day(res.to)}{res.skipped ? ` (${res.skipped} fora: sem o candle das 10h, curtos ou com buraco)` : ''}.
            {res.otherMove > 0 && <> Na janela da abertura o preço andou em média <b>{pct(res.openingMove).slice(1)}</b>, contra {pct(res.otherMove).slice(1)} nas outras janelas do mesmo tamanho.</>}</p>
          <table className="opening">
            <thead><tr><th>Operação</th><th>Dias</th><th>Com ganho</th><th>Média sem custo</th><th>Média com custo</th><th>Soma</th><th>Pior</th><th>Melhor</th><th>1ª / 2ª metade</th><th>Leitura</th></tr></thead>
            <tbody>{rows.map(([name, s]) => (s ? (
              <tr key={name}>
                <td>{name}</td><td>{s.days}</td><td>{share(s.winRate)}</td><td><Value n={s.gross} d={3} /></td><td><Value n={s.mean} d={3} /></td>
                <td><Value n={s.total} /></td><td><Value n={s.worst} /></td><td><Value n={s.best} /></td>
                <td><Value n={s.firstHalf} d={3} /> / <Value n={s.secondHalf} d={3} /></td><td className="muted">{verdict(s)}</td>
              </tr>) : <tr key={name}><td>{name}</td><td colSpan={9} className="muted">precisa de 2 pregões ou mais</td></tr>))}
            </tbody>
          </table>
          {res.source === 'profit' && res.recorded && (
            <p className="muted">Candles de 1 minuto gravados pela ponte do Profit ({res.recorded.days} {res.recorded.days === 1 ? 'pregão' : 'pregões'} desde {res.recorded.firstDay ? day(res.recorded.firstDay).slice(0, 5) : '—'}),
              juntados em candles de {tf}. {res.recorded.excludedBad ? <>{res.recorded.excludedBad} dia(s) ficaram de fora porque a conferência diária deu “ruim”. </> : null}O histórico só cresce com a ponte ligada durante o pregão.</p>)}
          <p className="muted">{res.source === 'profit' ? 'Com poucos pregões o resultado é quase só ruído: olhe o intervalo de confiança e a divisão em metades antes de acreditar. ' : 'Histórico do Yahoo: cerca de 60 dias em 5, 15 e 30 min, e 2 a 3 anos em 60 min. '}Considera que você consegue o preço exato de abertura e de fechamento do candle; na prática costuma ser um pouco pior. Sem impostos. Trocar muito de papel, tempo e número de candles até achar um número bom é sorte, não vantagem.</p>
        </>)}
    </section>
  );
}

type Check = { kind: string; verdict: Verdict; detail: string };
type DayResult = { day: string; symbol: string; verdict: Verdict; checks: Check[] };
type Cover = { symbol: string; days: number; minutes: number; firstDay: string | null; lastDay: string | null; todayMinutes: number };
type DataInfo = { bridgeConnected: boolean; suggestedDay: string; today: string; coverage: Cover[]; checks: DayResult[] };
const DOT: Record<Verdict, string> = { ok: 'ok', atencao: 'warn', ruim: 'error', sem_dados: 'off' };
const Badge = ({ v }: { v: Verdict }) => <span className="sb-chip"><span className={`dot ${DOT[v]}`} />{VERDICT_LABEL[v]}</span>;
const kindOrder = (k: string) => { const i = (KINDS as readonly string[]).indexOf(k); return i < 0 ? 99 : i; };

function ProfitData() {
  const [info, setInfo] = useState<DataInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const r = await fetch('/api/study/data').catch(() => null);
    const body = await r?.json().catch(() => null);
    if (r?.ok) { setInfo(body); setError(null); } else setError(body?.error ?? 'não foi possível ler os dados do Profit');
  };
  useEffect(() => { load(); }, []);

  const check = async () => {
    setBusy(true); setMsg(null);
    const r = await fetch('/api/study/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
    const body = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) { setMsg(body?.error ?? 'a conferência falhou'); return; }
    setMsg(body.results.length ? `Conferido: ${day(body.day)}.` : `${day(body.day)}: nada gravado nem informado pelo Profit para conferir.`);
    load();
  };

  return (
    <section>
      <h4>Dados do Profit: o que foi gravado e a conferência diária</h4>
      <p className="muted">A ponte grava candles de 1 minuto dos papéis da lista de RTD do Profit. Depois do fechamento (18:50) o Prophet compara o dia gravado com o que o próprio Profit informa do dia e com o yfinance e a brapi.
        Dia com resultado “ruim” fica fora dos estudos acima e é avisado no Telegram (atenção e sem dados não avisam). Limites e motivos em <code>estudo/conferencia-dados.md</code>.</p>
      {error && <p className="warn" role="alert">{error}</p>}
      {!info && !error && <p className="muted">Carregando…</p>}
      {info && (
        <>
          {!info.bridgeConnected && <p className="warn" role="alert">A ponte do Profit não está enviando dados agora.</p>}
          {info.coverage.length ? (
            <table>
              <thead><tr><th>Papel</th><th>Pregões gravados</th><th>Minutos</th><th>Desde</th><th>Último</th><th>Minutos hoje</th></tr></thead>
              <tbody>{info.coverage.map((c) => (
                <tr key={c.symbol}><td>{c.symbol}</td><td>{c.days}</td><td>{c.minutes}</td><td>{c.firstDay ? day(c.firstDay) : '—'}</td><td>{c.lastDay ? day(c.lastDay) : '—'}</td><td>{c.todayMinutes}</td></tr>))}
              </tbody>
            </table>
          ) : <p className="muted">Nenhum minuto gravado ainda. A gravação começa com o Profit aberto, durante o pregão.</p>}
          <div className="row wrap" style={{ margin: '8px 0' }}>
            <button onClick={check} disabled={busy}>{busy ? 'Conferindo…' : `Conferir agora (${day(info.suggestedDay)})`}</button>
            {msg && <span className="muted">{msg}</span>}
          </div>
          {info.checks.length ? (
            <table>
              <thead><tr><th>Dia</th><th>Papel</th><th>Resultado</th><th>Detalhe</th></tr></thead>
              <tbody>{info.checks.map((r) => (
                <tr key={`${r.day}${r.symbol}`}>
                  <td>{day(r.day)}</td><td>{r.symbol}</td><td><Badge v={r.verdict} /></td>
                  <td>{[...r.checks].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind)).map((c) => (
                    <div key={c.kind}><span className={`dot ${DOT[c.verdict]}`} /> <b>{KIND_LABEL[c.kind as keyof typeof KIND_LABEL] ?? c.kind}</b>: <span className="muted">{c.detail}</span></div>))}</td>
                </tr>))}
              </tbody>
            </table>
          ) : <p className="muted">Nenhuma conferência feita ainda. A primeira roda sozinha depois do fechamento de um dia com dados.</p>}
        </>)}
    </section>
  );
}

const NAMES = { strategy: 'Força relativa', equal: '50 em partes iguais', ibov: 'Ibovespa', cdi: 'CDI' } as const;
const KEYS = Object.keys(NAMES) as (keyof typeof NAMES)[];

function Strength() {
  return (
    <section>
      <h4>Força relativa: {force.approved ? 'aprovada' : 'reprovada'}</h4>
      <p className="muted">Uma vez por mês: dos 50 papéis mais negociados, os 10 que mais subiram em 12 meses (sem contar o último), em partes iguais, sem stop. Já com custo, sem impostos. Estudo rodado em {day(force.ran)}, com dados até {day(force.until)}; não se atualiza sozinho.</p>
      <table>
        <thead><tr><th>Ao ano</th>{force.periods.map((p) => <th key={p.name}>{p.name}</th>)}{force.periods.map((p) => <th key={p.name}>Pior queda {p.name}</th>)}</tr></thead>
        <tbody>{KEYS.map((k) => (
          <tr key={k}><td>{NAMES[k]}</td>{force.periods.map((p) => <td key={p.name}><Value n={p.annual[k]} d={1} /></td>)}{force.periods.map((p) => <td key={p.name}>{k === 'cdi' ? '—' : <Value n={p.drawdown[k]} d={0} />}</td>)}</tr>))}
        </tbody>
      </table>
      <p><b>Critérios gravados antes de rodar</b></p>
      <ul>{force.checks.map((c) => <li key={c.label}>{c.ok ? '✅' : '❌'} {c.label}</li>)}</ul>
      <table>
        <thead><tr><th>Ano</th>{KEYS.map((k) => <th key={k}>{NAMES[k]}</th>)}</tr></thead>
        <tbody>{force.years.map((y) => <tr key={y.year}><td>{y.year}</td>{KEYS.map((k) => <td key={k}><Value n={y[k]} d={1} /></td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}

/** Aba Estudos: perguntas testadas contra o passado, com os critérios à vista. */
export default function StudiesPanel() {
  return (
    <div className="stack">
      <p className="muted">Estudos olham o passado: servem para <b>desconfiar</b> de uma ideia antes de arriscar dinheiro. Nenhum é recomendação.</p>
      <Opening />
      <ProfitData />
      <Strength />
    </div>
  );
}
