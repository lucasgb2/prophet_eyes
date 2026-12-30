'use client';
import { useEffect, useState } from 'react';
import BaseNote from './BaseNote';
import BasePicker from './BasePicker';
import LineChart from './LineChart';
import TradesChart, { type Focus } from './TradesChart';
import { baseLabel, call, fewNote, isOn, mainTest, usePaperData, type Base, type Data, type Queue } from './api';
import { dmy, num, pct, pp, share, Tile, Val, VERDICT } from './format';
import { crosshairLabel } from '@/lib/chart-time';
import { PERIOD_S } from '@/lib/next-candle';
import { unfit, type Strategy } from '@/lib/strategy';
import { explainVerdict, describeStrategy, usedLess } from '@/lib/strategy-text';
import type { StrategyRow } from '@/lib/strategy-store';
import type { StrategyTest, TradeView } from '@/lib/strategy-test';
import type { Timeframe } from '@/lib/types';

const STRATEGY = 'var(--s1)', OTHER = 'var(--s2)', CONTEXT = 'var(--ctx)';
const REASON: Record<string, string> = { stop: 'stop loss', alvo: 'stop gain', tempo: 'prazo', 'sinal contrário': 'condição de venda', 'em aberto': 'em aberto no fim' };

/** Curva do resultado: a soma das operações (ações da B3) ou o patrimônio (um papel). */
function Curve({ r }: { r: StrategyTest }) {
  if (r.sums?.length) return (
    <LineChart title="Soma dos resultados, operação a operação" format={(v) => pct(v, 0)} rows={r.sums.map((x) => ({ t: x.t, v: [x.s, x.r] }))}
      note={r.openAtEnd > 1 ? `O último degrau são ${r.openAtEnd} operações ainda abertas no fim, contadas pelo último fechamento.` : undefined}
      lines={[{ name: 'Estratégia', color: STRATEGY }, { name: 'Mesmas datas, sem a estratégia', color: CONTEXT }]} />);
  const bova = r.series.some((x) => x.b != null), late = r.bova?.from != null && r.from != null && r.bova.from > r.from ? r.bova.from : null;
  return (
    <LineChart title="Patrimônio, partindo de 100" base={100} format={(v) => num(v, 0)} rows={r.series.map((x) => ({ t: x.t, v: [x.s * 100, x.h * 100, ...(bova ? [x.b == null ? null : x.b * 100] : [])] }))}
      note={bova && late ? `O BOVA11 parte de 100 em ${dmy(late)}, quando começam os dados dele.` : undefined}
      lines={[{ name: 'Estratégia', color: STRATEGY }, { name: `${r.symbol} comprado e segurado`, color: CONTEXT }, ...(bova ? [{ name: 'BOVA11 comprado e segurado', color: OTHER }] : [])]} />);
}

function Result({ r, id, def }: { r: StrategyTest; id: number; def: Strategy }) {
  const [focus, setFocus] = useState<Focus | null>(null);
  const universal = r.mode === 'universe', papers = r.byPaper ?? [];
  const when = PERIOD_S[r.timeframe as Timeframe] < 86400 ? crosshairLabel : dmy; // no intradiário, com a hora
  const show = (t: TradeView) => { setFocus({ symbol: t.symbol, entryTime: t.entryTime }); document.getElementById('st-trades')?.scrollIntoView({ block: 'start' }); };
  return (
    <>
      <div className="st-tiles">
        <Tile label="Operações" hint={r.avgBars != null ? `de ${num(r.avgBars, 0)} candles em média; ${num(r.perPaperYear, 1)} por ano em cada papel` : undefined}>{r.n.toLocaleString('pt-BR')}</Tile>
        <Tile label="Acerto" hint={r.payoff == null ? undefined : `ganho médio de ${num(r.payoff, 1)}× a perda média`}>{share(r.winRate)}</Tile>
        <Tile label="Média por operação" hint={`já com o custo; metade das operações deu menos de ${pct(r.medianPct)}`}><Val n={r.meanPct} /></Tile>
        <Tile label="Vantagem" hint={r.ruler.ciLow == null ? 'poucos meses para calcular o intervalo' : `intervalo de 95%: ${pp(r.ruler.ciLow)} a ${pp(r.ruler.ciHigh)}`}><Val n={r.ruler.edgePct} unit=" p.p." /></Tile>
        {r.bova && <Tile label="Contra o BOVA11" hint={`por operação, nas mesmas datas. Segurar o BOVA11 no período deu ${pct(r.bova.holdPct, 0)}`}><Val n={r.bova.edgePct} unit=" p.p." /></Tile>}
        <Tile label="Fator de lucro" hint="soma dos ganhos ÷ soma das perdas">{num(r.profitFactor)}</Tile>
        {!universal && <Tile label="Resultado total" hint={`segurar o papel deu ${pct(r.buyHoldPct, 0)}; maior queda de ${num(r.maxDrawdownPct, 0)}%`}><Val n={r.totalReturnPct} d={0} /></Tile>}
      </div>

      <div className="st-cols">
        <Curve r={r} />
        <section>
          <h4>Critérios</h4>
          <ul className="criteria">{r.criteria.map((c) => <li key={c.id}><span aria-label={c.ok ? 'passou' : 'falhou'}>{c.ok ? '✅' : '❌'}</span><span>{c.label}<small>{c.detail}</small></span></li>)}</ul>
          {r.verdict === 'aprovada' && r.ruler.notAbove != null && <p className="muted">Chance de a vantagem ser zero ou menos, pela reamostragem dos meses: {num(r.ruler.notAbove * 100, 1)}%.</p>}
        </section>
      </div>

      {(r.years?.length ?? 0) > 0 && (
        <section>
          <h4>Ano a ano</h4>
          <div className="scrollx"><table className="st-years">
            <thead><tr><th>Ano</th>{r.years.map((y) => <th key={y.year}>{y.year}</th>)}</tr></thead>
            <tbody>
              <tr><th>Operações</th>{r.years.map((y) => <td key={y.year}>{y.n.toLocaleString('pt-BR')}</td>)}</tr>
              <tr><th>Média por operação</th>{r.years.map((y) => <td key={y.year}><Val n={y.meanPct} /></td>)}</tr>
              <tr><th>Vantagem</th>{r.years.map((y) => <td key={y.year}><Val n={y.edgePct} unit=" p.p." /></td>)}</tr>
            </tbody></table></div>
        </section>)}

      {r.n > 0 && (
        <section id="st-trades">
          <h4>Operações no gráfico</h4>
          <TradesChart test={id} def={def} papers={papers.length ? papers : r.symbol ? [{ symbol: r.symbol, n: r.n }] : []} focus={focus} />
          <details>
            <summary>Lista de operações{r.n > r.trades.length ? ` (as últimas ${r.trades.length} de ${r.n.toLocaleString('pt-BR')})` : ` (${r.n})`}</summary>
            <div className="scrollx"><table className="st-ops">
              <thead><tr><th>Entrada</th><th>Saída</th>{universal && <th>Papel</th>}<th className="n">Comprou a</th><th className="n">Vendeu a</th><th className="n">Resultado</th><th className="n">Vantagem</th>{r.bova && <th className="n">BOVA11</th>}<th>Saiu por</th><th /></tr></thead>
              <tbody>{[...r.trades].reverse().map((t) => (
                <tr key={`${t.symbol}${t.entryTime}`}><td>{when(t.entryTime)}</td><td>{when(t.exitTime)}</td>{universal && <td>{t.symbol}</td>}<td className="n">{num(t.entryPrice)}</td><td className="n">{num(t.exitPrice)}</td>
                  <td className="n"><Val n={t.retPct} /></td><td className="n"><Val n={t.edgePct} unit=" p.p." /></td>{r.bova && <td className="n">{pct(t.bovaPct)}</td>}<td className="muted">{REASON[t.reason] ?? t.reason}</td>
                  <td>{(papers.length > 0 || !universal) && <button onClick={() => show(t)}>Ver no gráfico</button>}</td></tr>))}
              </tbody></table></div>
          </details>
        </section>)}

      <details className="muted">
        <summary>Como este teste é feito</summary>
        <p>{universal ? `Diário de ${r.papers} ações da B3, cada uma só nos dias em que estava entre as 50 mais negociadas` : `${r.symbol} em ${r.timeframe}`}, de {dmy(r.from)} a {dmy(r.to)}. O sinal vale no fechamento do candle, a compra é na abertura do seguinte, com 0,2% de custo por operação (ida e volta) e uma posição por papel. Se a abertura já vier além do stop ou do alvo, não compra.</p>
        <p><b>Vantagem:</b> cada operação é comparada com {universal ? 'a média de todas as ações líquidas compradas na mesma abertura e vendidas no mesmo dia' : 'a média do mesmo papel comprado em qualquer candle e segurado pelo mesmo tempo'}. <b>Preços embaralhados:</b> a mesma regra em {r.placebo.runs} históricos com os candles fora de ordem, onde não há nada a explorar; ela rendeu {pct(r.placebo.meanPct)} por operação neles.</p>
        <p>Os critérios foram fixados antes do primeiro teste (estudo/estrategia/criterios.md). {universal ? 'O período já era conhecido por quem escreveu as regras: a prova mais honesta é a dos robôs, daqui para a frente.' : 'Aprovada em um papel não vale para os outros.'} Nada disso é recomendação.</p>
      </details>
    </>
  );
}

/** Desempenho: o veredito em uma frase, os números, a curva, os critérios e cada operação no gráfico. */
export default function Performance({ s, base, span, queue, onTest }: { s: StrategyRow; base: Base; span: Data['span']; queue: Queue | null; onTest: (b: Base) => Promise<number | null> }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [where, setWhere] = useState<Base>(base);
  const [open, setOpen] = useState(false); // escolhendo onde testar
  const [data, setData] = useState<{ id: number; result: StrategyTest; def: Strategy } | null>(null);
  const [error, setError] = useState('');
  // o escolhido; senão o da comparação da biblioteca, o principal ou, sem nenhum das regras de agora, o mais novo
  const t = s.tests.find((x) => x.id === picked) ?? s.tests.find((x) => x.current && isOn(x, base)) ?? mainTest(s) ?? s.tests[0] ?? null;

  useEffect(() => {
    if (!t) return;
    let stale = false;
    call(`/api/strategies/test?id=${t.id}`).then((r) => { if (stale) return; if (r.ok) { setData({ id: t.id, ...r.body }); setError(''); } else setError(r.error); });
    return () => { stale = true; };
  }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (b: Base) => { setOpen(false); const id = await onTest(b); if (id) setPicked(id); };
  const no = unfit(s.def, where.mode === 'universe' ? 'b3' : where.market, where.mode === 'universe' ? '1d' : where.timeframe);
  const again: Base | null = t && { mode: t.mode, market: (t.market ?? 'b3') as Base['market'], symbol: t.symbol ?? where.symbol, timeframe: t.timeframe as Base['timeframe'] };
  const paper = usePaperData(where), few = fewNote(s, where, paper);
  const picker = (
    <>
      <div className="st-bar">
        <BasePicker base={where} onChange={setWhere} />
        <button className="on" disabled={!!queue || !!no || paper?.level === 'none'} onClick={() => run(where)}>{queue ? 'Testando…' : 'Testar no histórico'}</button>
        {no ? <span className="warn">{no}</span> : few && <span className="st-few">{few}</span>}
      </div>
      {where.mode === 'symbol' && !no && <BaseNote base={where} data={paper} tests={[]} strategies={[s]} onBase={setWhere} />}
    </>);

  if (!t) return (
    <section className="st-empty">
      <h4>{queue ? 'Testando no histórico…' : 'Esta estratégia ainda não foi testada'}</h4>
      <p className="muted">O teste refaz as operações que ela teria feito no passado e compara com ficar comprado o mesmo tempo sem ela, com o BOVA11 e com preços embaralhados. Leva alguns segundos.</p>
      {picker}
    </section>);

  const r = data?.id === t.id ? data.result : null;
  return (
    <div className="st-page">
      <div className="st-bar">
        <label className="muted">Teste em{' '}
          <select value={t.id} onChange={(e) => setPicked(Number(e.target.value))}>
            {s.tests.map((x) => <option key={x.id} value={x.id}>{baseLabel(x)}, {dmy(x.testedAt)}{x.current ? '' : x.oldRuler ? ' (régua antiga)' : ' (regras antigas)'}</option>)}</select></label>
        <button disabled={!!queue} onClick={() => again && run(again)}>{queue ? 'Testando…' : 'Testar de novo'}</button>
        <button aria-expanded={open} disabled={!!queue} onClick={() => { setOpen(!open); setWhere((w) => ({ ...w, mode: t.mode === 'universe' ? 'symbol' : 'universe' })); }}>{t.mode === 'universe' ? 'Testar em um papel' : 'Testar em outro lugar'}</button>
      </div>
      {open && picker}
      {error && <p className="warn" role="alert">{error}</p>}
      {!r ? !error && <p className="muted">Carregando…</p> : (
        <>
          <div className={`st-verdict ${r.verdict}`}><p><b>{VERDICT[r.verdict].join(' ')}.</b> {explainVerdict(r)}</p></div>
          {!t.current && <div className="warn" role="note">{t.oldRuler ? 'Este teste usou a régua antiga, que favorecia quem compra queda. Teste de novo para comparar com as outras.' : 'Este teste é de regras que a estratégia não usa mais:'}
            {!t.oldRuler && <ul>{describeStrategy(data!.def).map((l) => <li key={l}>{l}</li>)}</ul>}</div>}
          {t.current && t.mode === 'universe' && usedLess(t, span?.from) && <div className="warn" role="note">Este teste usou o histórico desde {dmy(t.from)}. O Prophet agora tem o diário da B3 desde {dmy(span!.from)}: use “Testar de novo” para ver o período inteiro.</div>}
          <Result key={t.id} r={r} id={t.id} def={data!.def} />
        </>)}
    </div>
  );
}
