'use client';
import { useMemo, useState } from 'react';
import BaseNote from './BaseNote';
import BasePicker from './BasePicker';
import { fewNote, testOn, testScore, usePaperData, type Base, type Data, type Queue } from './api';
import { cap, count, groupOf, GROUPS, num, pct, pp, share, Val, VerdictBadge, type Group } from './format';
import { unfit } from '@/lib/strategy';
import { templateOf } from '@/lib/strategy-catalog';
import { LUCK, MIN_TRADES } from '@/lib/strategy-test';
import { summaryLine, usedLess } from '@/lib/strategy-text';
import type { StrategyRow, TestSummary } from '@/lib/strategy-store';

type Row = { s: StrategyRow; t: TestSummary | null; group: Group; no: string | null };
type Key = 'name' | 'verdict' | 'n' | 'winRate' | 'meanPct' | 'edgePct' | 'bovaEdgePct' | 'profitFactor' | 'avgBars' | 'use';
const COLS: { key: Key; label: string; hint: string }[] = [
  { key: 'verdict', label: 'Teste', hint: 'Aprovada só se passar em todos os critérios, que foram fixados antes de qualquer teste' },
  { key: 'n', label: 'Operações', hint: 'Operações no período do teste. Poucas operações não provam nada' },
  { key: 'winRate', label: 'Acerto', hint: 'Operações com ganho. Sozinho engana: dá para acertar muito e perder dinheiro' },
  { key: 'meanPct', label: 'Média por operação', hint: 'Resultado médio de cada operação, já com 0,2% de custo' },
  { key: 'edgePct', label: 'Vantagem', hint: 'Quanto cada operação rendeu a mais que o mesmo tempo comprado sem a estratégia' },
  { key: 'bovaEdgePct', label: 'Contra o BOVA11', hint: 'Quanto cada operação rendeu a mais que o BOVA11 nas mesmas datas' },
  { key: 'profitFactor', label: 'Fator de lucro', hint: 'Soma dos ganhos dividida pela soma das perdas. Acima de 1, ganha dinheiro' },
  { key: 'avgBars', label: 'Duração', hint: 'Quanto tempo cada operação ficou aberta, em média' },
  { key: 'use', label: 'Em uso', hint: 'Robôs rodando e avisos ligados' },
];

/** Valor para ordenar; null vai sempre para o fim. */
function sortValue(r: Row, k: Key): number | string | null {
  if (k === 'name') return r.s.name.toLowerCase();
  if (k === 'use') return r.s.robots.running + r.s.alerts.filter((a) => a.active).length;
  if (k === 'verdict') return testScore(r.t);
  return r.t?.[k] ?? null;
}

/** Vantagem com o intervalo de 95%, na mesma escala em todas as linhas. Cinza: o intervalo passa pelo zero. */
function Interval({ t, lim }: { t: TestSummary; lim: number }) {
  if (t.edgePct == null || t.ciLow == null || t.ciHigh == null) return null;
  const W = 150, H = 20, X = (v: number) => W / 2 + (Math.max(-lim, Math.min(lim, v)) / lim) * (W / 2 - 6);
  const sure = t.ciLow > 0 || t.ciHigh < 0;
  return (
    <svg width={W} height={H} role="img" aria-label={`intervalo de 95%: de ${pp(t.ciLow)} a ${pp(t.ciHigh)}`} className={`st-ci${sure ? ' sure' : ''}`}>
      <title>{`${pp(t.edgePct)} por operação; intervalo de 95%: de ${pp(t.ciLow)} a ${pp(t.ciHigh)}${sure ? '' : ' (passa pelo zero: não dá para separar do acaso)'}`}</title>
      <line x1={W / 2} x2={W / 2} y1={0} y2={H} className="axis" />
      <line x1={X(t.ciLow)} x2={X(t.ciHigh)} y1={H / 2} y2={H / 2} className="range" />
      {t.ciLow < -lim && <path d={`M${X(-lim) + 5},${H / 2 - 4}l-5,4l5,4`} className="range" />}
      {t.ciHigh > lim && <path d={`M${X(lim) - 5},${H / 2 - 4}l5,4l-5,4`} className="range" />}
      {Math.abs(t.edgePct) <= lim && <circle cx={X(t.edgePct)} cy={H / 2} r={4} className="mean" />}
    </svg>
  );
}

/** A biblioteca: todas as estratégias lado a lado, medidas do mesmo jeito. */
export default function Library({ data, base, onBase, queue, onTest, onStop, onOpen, onNew }: {
  data: Data; base: Base; onBase: (b: Base) => void; queue: Queue | null;
  onTest: (ids: number[]) => void; onStop: () => void; onOpen: (id: number, tab?: 'use') => void; onNew: () => void;
}) {
  const [group, setGroup] = useState<Group | 'todas'>('todas');
  const [sort, setSort] = useState<{ key: Key; down: boolean }>({ key: 'verdict', down: true });
  const market = base.mode === 'universe' ? 'b3' : base.market, tf = base.mode === 'universe' ? '1d' : base.timeframe;
  const rows = useMemo(() => data.strategies.map((s): Row => ({ s, t: testOn(s, base), group: groupOf(s), no: unfit(s.def, market, tf) })), [data, base, market, tf]);
  const shown = rows.filter((r) => group === 'todas' || r.group === group).sort((a, b) => {
    const x = sortValue(a, sort.key), y = sortValue(b, sort.key);
    if (x == null || y == null) return (x == null ? 1 : 0) - (y == null ? 1 : 0) || a.s.id - b.s.id;
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1) || a.s.id - b.s.id;
  });
  const paper = usePaperData(base), empty = paper?.level === 'none', min = MIN_TRADES[base.mode];
  const pending = empty ? [] : shown.filter((r) => !r.t && !r.no).map((r) => r.s.id);
  // testes de quando havia menos história: o diário da B3 guardado cresce para trás
  const from = base.mode === 'universe' ? data.span?.from : paper?.from, redo = shown.filter((r) => r.t && !r.no && usedLess(r.t, from)).map((r) => r.s.id);
  // a escala vem de quem tem operações suficientes e do intervalo típico: um enorme espremeria os outros (ele ganha setas)
  const reach = rows.flatMap(({ t }) => (t && t.n >= MIN_TRADES[base.mode] ? [Math.max(Math.abs(t.ciLow ?? 0), Math.abs(t.ciHigh ?? 0))] : [])).sort((a, b) => a - b);
  const lim = Math.max(0.5, Math.ceil(Math.min(reach.at(-1) ?? 0, 2 * (reach[reach.length >> 1] ?? 0)) * 2) / 2);

  // a contagem é do que está na tabela, com o filtro de grupo
  const tally = (v: TestSummary['verdict'] | null, one: string, many = `${one}s`) => { const n = shown.filter((r) => (r.t?.verdict ?? null) === v).length; return <><b>{n}</b> {n === 1 ? one : many}</>; };
  const running = shown.reduce((a, r) => a + r.s.robots.running, 0), alerts = shown.reduce((a, r) => a + r.s.alerts.filter((x) => x.active).length, 0);
  const by = (key: Key) => setSort((o) => ({ key, down: o.key === key ? !o.down : key !== 'name' }));
  const head = (key: Key, label: string, hint?: string) => (
    <th key={key} className={key === 'name' ? undefined : `c-${key}`} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : undefined}>
      <button title={hint} onClick={() => by(key)}>{label}{sort.key === key && <span aria-hidden="true"> {sort.down ? '▾' : '▴'}</span>}</button></th>);

  return (
    <>
      <div className="st-bar">
        <span className="seg" role="group" aria-label="Quais estratégias mostrar">
          {(['todas', 'classica', 'autoral', 'minha'] as const).map((g) => (
            <button key={g} className={group === g ? 'on' : ''} aria-pressed={group === g} title={g === 'todas' ? undefined : GROUPS[g].hint} onClick={() => setGroup(g)}>
              {g === 'todas' ? 'Todas' : GROUPS[g].many} ({g === 'todas' ? rows.length : rows.filter((r) => r.group === g).length})</button>))}
        </span>
        <span className="muted">Comparar em</span><BasePicker base={base} onChange={onBase} />
        <span className="grow" />
        {queue ? <><span role="status">Testando {queue.done + 1} de {queue.ids.length}…</span><button onClick={onStop}>Parar</button></>
          : pending.length > 0 && <button onClick={() => onTest(pending)}>Testar {pending.length === 1 ? 'a que falta' : `as ${pending.length} que faltam`}</button>}
        <button className="on" disabled={data.strategies.length >= data.max} title={data.strategies.length >= data.max ? `Limite de ${data.max} estratégias` : undefined} onClick={onNew}>+ Nova estratégia</button>
      </div>

      <BaseNote base={base} data={paper} span={data.span} tests={shown.flatMap((r) => r.t ?? [])} strategies={data.strategies} onBase={onBase} redo={{ count: redo.length, busy: !!queue, run: () => onTest(redo) }} />

      <div className="st-table">
        <table>
          <thead><tr>{head('name', 'Estratégia')}{COLS.map((c) => head(c.key, c.label, c.hint))}</tr></thead>
          <tbody>{shown.map(({ s, t, group: g, no }) => {
            const on = s.alerts.filter((a) => a.active).length, turn = queue ? queue.ids.indexOf(s.id) - queue.done : -1; // 0: é a vez dela
            const few = t || no ? null : fewNote(s, base, paper);
            return (
              <tr key={s.id} onClick={() => onOpen(s.id)}>
                <td className="c-name"><button className="link" onClick={(e) => { e.stopPropagation(); onOpen(s.id); }}>{s.name}</button>
                  <span className="jtag" title={GROUPS[g].hint}>{templateOf(s.template)?.family ?? GROUPS[g].one}</span>
                  <small title={cap(summaryLine(s.def))}>{cap(summaryLine(s.def))}</small></td>
                {turn >= 0 ? <td colSpan={8} className="muted">{turn ? 'Na fila' : 'Testando…'}</td>
                  : !t ? <td colSpan={8} className="muted">{no ?? (empty ? 'Sem dados deste papel para testar.' : <>Ainda não testada aqui. <button disabled={!!queue} onClick={(e) => { e.stopPropagation(); onTest([s.id]); }}>Testar</button>
                    {few && <span className="st-few"> {few}</span>}</>)}</td> : (
                    <>
                      <td className="c-verdict" title={t.verdict !== 'inconclusiva' ? undefined : t.n < min ? `Poucas operações: o mínimo para julgar é ${min}` : 'Menos de um ano de histórico: não dá para julgar'}><VerdictBadge v={t.verdict} /></td>
                      <td className="c-n">{t.n.toLocaleString('pt-BR')}{t.n < min && <span className="st-few"> de {min}</span>}</td>
                      <td className="c-winRate">{share(t.winRate)}</td>
                      <td className="c-meanPct"><Val n={t.meanPct} /></td>
                      <td className="c-edgePct"><span><Val n={t.edgePct} unit=" p.p." /><Interval t={t} lim={lim} /></span></td>
                      <td className="c-bovaEdgePct">{t.bovaEdgePct == null ? '—' : <Val n={t.bovaEdgePct} unit=" p.p." />}</td>
                      <td className="c-profitFactor">{num(t.profitFactor)}</td>
                      <td className="c-avgBars">{t.avgBars == null ? '—' : tf === '1d' ? count(Math.round(t.avgBars), 'pregão', 'pregões') : count(Math.round(t.avgBars), 'candle', 'candles')}</td>
                    </>)}
                <td className="c-use">{s.robots.running > 0 || on > 0
                  ? <button title={`${count(s.robots.running, 'robô rodando', 'robôs rodando')}, ${count(on, 'aviso ligado', 'avisos ligados')}`} onClick={(e) => { e.stopPropagation(); onOpen(s.id, 'use'); }}>{s.robots.running > 0 && `🤖 ${s.robots.running}`}{s.robots.running > 0 && on > 0 && ' · '}{on > 0 && `🔔 ${on}`}</button>
                  : <button title="Ligar robôs de teste ou avisos com esta estratégia" onClick={(e) => { e.stopPropagation(); onOpen(s.id, 'use'); }}>Usar</button>}</td>
              </tr>);
          })}
          {!shown.length && <tr><td colSpan={10} className="muted">Nenhuma estratégia aqui. Use “Nova estratégia” para criar a sua.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="st-notes muted">
        <p>{tally('aprovada', 'aprovada')}, {tally('reprovada', 'reprovada')}, {tally('inconclusiva', 'inconclusiva')} e {tally(null, 'sem teste aqui', 'sem teste aqui')}.{running + alerts > 0 && ` ${count(running, 'robô rodando', 'robôs rodando')} e ${count(alerts, 'aviso ligado', 'avisos ligados')}.`}</p>
        <p><b>Vantagem</b> é quanto cada operação rendeu a mais que {base.mode === 'universe' ? 'comprar todas as ações líquidas nas mesmas datas' : 'comprar o mesmo papel em qualquer dia, pelo mesmo tempo'}. O ponto é a média e o traço, o intervalo de 95% (a escala vai de {pct(-lim, 1).replace('%', '')} a {pct(lim, 1).replace('%', '')} p.p.). <b>Em cinza, o traço passa pelo zero</b>: não dá para separar do acaso.</p>
        <p>Quanto mais regras você testa, maior a chance de uma passar por sorte: em preços sorteados, passaram {num(LUCK * 100, 1)}% dos testes.{data.variations > 0 && ` Você já testou ${count(data.variations, 'regra diferente', 'regras diferentes')}, o que dá uns ${share(1 - (1 - LUCK) ** data.variations)} de chance de pelo menos uma aprovação falsa.`}</p>
      </div>
    </>
  );
}
