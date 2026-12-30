'use client';
import type { IndicatorId } from '@/lib/indicators';
import type { Level } from '@/lib/levels';
import type { Suggestion } from '@/lib/suggest';
import type { ToolCtx } from './registry';

/** Dados e ações que a tela principal entrega ao painel de indicadores sugeridos. */
export type SuggestCtx = {
  cards: { id: IndicatorId; label: string; s: Suggestion | null }[];
  levelOf: (id: string) => Level | undefined;
  /** Último fechamento, para dizer se o gatilho está acima ou abaixo do preço. */
  lastClose: number;
  /** Quando o ranking e os gatilhos foram calculados. */
  updatedAt: Date | null;
  /** Indicadores já ligados no gráfico. */
  active: string[];
  onApply: (id: IndicatorId) => void;
  onFollow: (id: IndicatorId) => void;
  onHelp: (id: IndicatorId) => void;
  onRankHelp: () => void;
};

const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2).replace('.', ',')}`;
const px = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Ranking dos indicadores do papel e timeframe da aba, com o gatilho de cada um (ferramenta da barra lateral). */
export default function SuggestPanel({ ctx }: { ctx: ToolCtx }) {
  const sg = ctx.suggest;
  if (!sg) return <p className="muted">Abra a aba de um papel para ver os indicadores sugeridos.</p>;
  return (
    <div>
      <div className="sughead"><b>{ctx.symbol} · {ctx.timeframe}</b><button className="help" aria-label="Como ler os indicadores sugeridos" title="Como ler os indicadores sugeridos" onClick={sg.onRankHelp}>?</button></div>
      <p className="muted">Ordenados por quanto as compras de cada indicador superaram, no passado, comprar em um candle qualquer (a régua). Em cada cartão, o preço de fechamento que faria o indicador dar sinal hoje. Para escolher um, comece pela “Vantagem” e confira quantas compras há (veja o ?). Não é recomendação.</p>
      {sg.updatedAt && <p className="muted" title="Recalculado quando um candle novo aparece">Calculado às {sg.updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>}
      {sg.cards.map(({ id, label, s }) => {
        const l = sg.levelOf(id), inUse = sg.active.includes(id);
        return (
          <div className="sugcard" key={id}>
            <div className="sughead">
              <b>{label}</b>
              <button className="help" aria-label={`Como funciona: ${label}`} title="Como funciona" onClick={() => sg.onHelp(id)}>?</button>
              <span className="grow" />
              <button disabled={inUse} onClick={() => sg.onApply(id)}>{inUse ? 'Em uso' : 'Aplicar'}</button>
            </div>
            {s ? (
              <>
                <div className="sugrow"><span>Compras: <b>{s.signals}</b></span><span>Acerto: <b>{pct(s.hitRate)}</b> <span className="muted">(régua {pct(s.baseHitRate)})</span></span></div>
                <div className="sugrow"><span>Ret. líq.: <b>{signed(s.avgReturnPct)}%</b> <span className="muted">(régua {signed(s.baseAvgPct)}%)</span></span></div>
                <div className="sugrow"><span>Vantagem: <b style={{ color: s.edgePct > 0 ? '#26a69a' : '#ef5350' }}>{signed(s.edgePct)} p.p.</b></span></div>
                {s.edgeFirstPct != null && s.edgeSecondPct != null && <div className="sugrow"><span>1ª metade <b>{signed(s.edgeFirstPct)}</b></span><span>2ª metade <b>{signed(s.edgeSecondPct)}</b></span></div>}
                {s.edgePct <= 0 ? <div className="sugwarn">Não superou a régua</div> : !s.stable && <div className="sugwarn">Vantagem instável entre as duas metades</div>}
                {s.sell && <div className="sugrow muted"><span>Vendas: {s.sell.signals} · caiu depois em {pct(s.sell.fallRate)} (régua {pct(s.sell.baseFallRate)})</span></div>}
              </>
            ) : <div className="muted">Sem dados suficientes de sinais.</div>}
            {l && (
              <div className="suglevels">
                {l.active !== 0 && <div style={{ color: l.active > 0 ? '#26a69a' : '#ef5350' }}>Sinal de {l.active > 0 ? 'compra' : 'venda'} agora</div>}
                {l.buy != null && <div style={{ color: '#26a69a' }}>Compra se fechar {l.buy >= sg.lastClose ? 'acima de' : 'abaixo de'} {px(l.buy)}</div>}
                {l.sell != null && <div style={{ color: '#ef5350' }}>Venda se fechar {l.sell >= sg.lastClose ? 'acima de' : 'abaixo de'} {px(l.sell)}</div>}
                {l.buy == null && l.sell == null && l.active === 0 && <div className="muted">Sem gatilho a ±15% do preço atual</div>}
              </div>
            )}
            <button className="follow" title="Abre a aba Robôs já com este indicador" onClick={() => sg.onFollow(id)}>Acompanhar</button>
          </div>);
      })}
      {!sg.cards.length && <span className="muted">Sem dados suficientes de sinais.</span>}
    </div>
  );
}
