'use client';
import { useEffect, useState } from 'react';
import { MIN_SAMPLE, type Stats } from '@/lib/performance';
import type { Report } from '@/lib/performance-store';
import { parseNum } from '@/lib/risk';

const color = (n: number) => (n >= 0 ? '#26a69a' : '#ef5350');
const num = (n: number, d = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (n: number, cur: string) => (cur === 'R$' ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : `${n.toLocaleString('pt-BR', { maximumFractionDigits: cur === 'BTC' ? 8 : 2 })} ${cur}`);
const signed = (n: number, cur: string) => `${n > 0 ? '+' : ''}${money(n, cur)}`;
const r = (n: number | null) => (n == null ? '—' : `${n > 0 ? '+' : ''}${num(n)} R`);
const rate = (s: Stats) => `${Math.round((s.wins / s.n) * 100)}%`;

export default function PerformancePanel() {
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch('/api/performance').then((res) => (res.ok ? res.json() : Promise.reject())).then(setReport).catch(() => setFailed(true));
  }, []);

  if (failed) return <p className="warn" role="alert">Não foi possível montar o relatório.</p>;
  if (!report) return <span className="muted">Calculando…</span>;
  return (
    <div className="stack">
      <p className="muted">Só operações reais <b>encerradas</b>{report.open ? ` (${report.open} ainda aberta${report.open > 1 ? 's' : ''})` : ''}. <b>R</b> é o quanto você aceitou perder na entrada: arriscando R$ 100, ganhar R$ 150 é +1,50 R e sair no stop é −1 R.</p>
      {!report.currencies.length && <p>Nenhuma operação encerrada ainda. Registre cada compra na carteira, com stop e tipo de entrada, e marque “Vendi” quando sair.</p>}
      {report.currencies.map((c) => <Currency key={c.currency} c={c} />)}
      <p className="muted">Descontado 0,1% de custo por operação; não inclui impostos nem outras taxas. Registros excluídos do diário somem daqui: apague só o que foi digitado errado.</p>
    </div>
  );
}

function Currency({ c }: { c: Report['currencies'][number] }) {
  const { currency: cur, total: t, comparison: cmp } = c;
  const [capital, setCapital] = useState('');
  useEffect(() => { try { setCapital(JSON.parse(localStorage.getItem(`prophet_risk_${cur}`) ?? '{}').capital ?? ''); } catch {} }, [cur]);
  const cap = parseNum(capital);
  const ofCap = (n: number) => (cap > 0 ? ` (${num((n / cap) * 100)}% do capital)` : '');
  const stat = (label: string, value: string, tint?: number, extra?: string) => (
    <div className="stat"><span className="muted">{label}</span><b style={tint == null ? undefined : { color: color(tint) }}>{value}</b>{extra && <span className="muted">{extra}</span>}</div>);
  const discipline = [
    t.withoutStop && `${t.withoutStop} sem stop`,
    t.lateStop && `${t.lateStop} com stop colocado depois da compra`,
    t.widened && `${t.widened} com o stop afastado ou apagado`,
    t.beyondPlan && `${t.beyondPlan} com perda maior que a planejada`,
  ].filter(Boolean) as string[];

  return (
    <section aria-label={`Desempenho em ${cur}`}>
      <h4>Em {cur}</h4>
      {t.n < MIN_SAMPLE && <p className="warn">{t.n} {t.n === 1 ? 'operação' : 'operações'}: com menos de {MIN_SAMPLE}, estes números podem ser pura sorte. Não aumente o tamanho por causa deles.</p>}
      <div className="stats">
        {stat('Resultado', signed(t.money, cur), t.money, ofCap(t.money).trim())}
        {stat('Média por operação', r(t.avgR), t.avgR ?? undefined, `em ${t.nR} com stop`)}
        {stat('Operações / acerto', `${t.n} · ${rate(t)}`)}
        {stat('Ganho médio / perda média', `${r(t.avgWinR)} / ${r(t.avgLossR)}`)}
        {stat('Maior queda do acumulado', money(t.maxDrawdown, cur), undefined, `${num(t.maxDrawdownR)} R${ofCap(t.maxDrawdown)}`)}
        {t.avgRisk != null && stat('Risco por operação (médio)', money(t.avgRisk, cur), undefined, `maior: ${money(t.maxRisk!, cur)}${ofCap(t.maxRisk!)}`)}
      </div>

      <h4>Disciplina</h4>
      {discipline.length ? <p className="warn">{discipline.join(' · ')}.</p> : <p>Todas com stop desde a compra, nunca afastado, e nenhuma perda além do planejado.</p>}

      {cmp && (
        <>
          <h4>O mesmo dinheiro, nos mesmos dias</h4>
          {!cmp.n ? <p className="muted">Sem dados de CDI e Ibovespa para esses períodos agora.</p> : (
            <>
              <table>
                <thead><tr><th>Onde</th><th>Resultado</th><th>Sua diferença</th></tr></thead>
                <tbody>
                  <tr><td>Suas operações</td><td style={{ color: color(cmp.yours) }}>{signed(cmp.yours, cur)}</td><td>—</td></tr>
                  <tr><td>CDI</td><td>{signed(cmp.cdi, cur)}</td><td style={{ color: color(cmp.yours - cmp.cdi) }}>{signed(cmp.yours - cmp.cdi, cur)}</td></tr>
                  <tr><td>Ibovespa</td><td>{signed(cmp.ibov, cur)}</td><td style={{ color: color(cmp.yours - cmp.ibov) }}>{signed(cmp.yours - cmp.ibov, cur)}</td></tr>
                </tbody>
              </table>
              <p className="muted">{cmp.n < t.n ? `Compara ${cmp.n} de ${t.n} operações (faltam dados para as outras). ` : ''}Aproximação pelos fechamentos diários. Não conta o dinheiro que ficou parado entre as operações.</p>
            </>)}
        </>)}

      <h4>Por tipo de entrada</h4>
      <table>
        <thead><tr><th>Tipo</th><th>Operações</th><th>Acerto</th><th>Média em R</th><th>Resultado</th></tr></thead>
        <tbody>{c.setups.map((s) => (
          <tr key={s.setup}><td>{s.setup}</td><td>{s.stats.n}</td><td>{rate(s.stats)}</td><td>{r(s.stats.avgR)}</td><td style={{ color: color(s.stats.money) }}>{signed(s.stats.money, cur)}</td></tr>))}</tbody>
      </table>
    </section>
  );
}
