import type { ReactNode } from 'react';
import { templateOf } from '@/lib/strategy-catalog';
import { helpHead } from '@/lib/strategy-text';
import type { Verdict } from '@/lib/strategy-test';

type N = number | null | undefined;
/** Número com vírgula, sem "-0,00". */
export const num = (n: N, d = 2) => (n == null ? '—' : (Number(n.toFixed(d)) || 0).toFixed(d).replace('.', ','));
const signed = (n: N, d: number, unit: string) => (n == null ? '—' : `${Number(n.toFixed(d)) > 0 ? '+' : ''}${num(n, d)}${unit}`);
export const pct = (n: N, d = 2) => signed(n, d, '%');
export const pp = (n: N, d = 2) => signed(n, d, ' p.p.');
export const share = (n: N) => (n == null ? '—' : `${Math.round(n * 100)}%`);
export const dmy = (t: N) => (t == null ? '—' : new Date((t - 3 * 3600) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/'));
export const count = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
/** Primeira letra maiúscula, para uma condição que vira frase. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Ganho em verde, perda em vermelho; o sinal diz o mesmo sem a cor. */
export const Val = ({ n, d = 2, unit = '%' }: { n: N; d?: number; unit?: '%' | ' p.p.' }) =>
  <span className={n == null || Number(n.toFixed(d)) === 0 ? undefined : n > 0 ? 'gain' : 'loss'}>{signed(n, d, unit)}</span>;

export const VERDICT: Record<Verdict, [icon: string, label: string]> = { aprovada: ['✅', 'Aprovada'], reprovada: ['❌', 'Reprovada'], inconclusiva: ['⚠️', 'Inconclusiva'] };
export const VerdictBadge = ({ v }: { v: Verdict | null }) => (v ? <span className={`verdict ${v}`}>{VERDICT[v][0]} {VERDICT[v][1]}</span> : <span className="verdict">Sem teste</span>);
/** A resposta a "a regra ajudou?", com o ícone e a cor do veredito. */
export const HelpBadge = ({ t }: { t: { verdict: Verdict; edgePct: number | null } }) => <span className={`verdict ${t.verdict}`}>{VERDICT[t.verdict][0]} {helpHead(t)}</span>;
/** Liga a comparação com o BOVA11, que não entra em nenhuma das respostas. */
export const BovaSwitch = ({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) => (
  <label className="muted" title="Só para comparar: o BOVA11 não muda nenhuma das respostas"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /> Comparar com o BOVA11</label>);

export type Group = 'classica' | 'autoral' | 'minha';
export const GROUPS: Record<Group, { one: string; many: string; hint: string }> = {
  classica: { one: 'Clássica', many: 'Clássicas', hint: 'Ensinadas nas escolas e cartilhas de trade' },
  autoral: { one: 'Original', many: 'Originais', hint: 'Criadas para o Prophet, a partir de uma hipótese sobre o mercado' },
  minha: { one: 'Minha', many: 'Minhas', hint: 'As que você criou ou copiou' },
};
export const groupOf = (s: { template: string | null }): Group => templateOf(s.template)?.group ?? 'minha';

/** Um número de destaque com o que ele quer dizer logo abaixo. */
export const Tile = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <div className="st-tile"><span>{label}</span><b>{children}</b>{hint && <small>{hint}</small>}</div>);
