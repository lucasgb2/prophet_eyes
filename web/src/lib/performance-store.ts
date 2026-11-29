/** Lê as operações encerradas e as séries de comparação. */
import { pool } from './db';
import { splitPair, type MarketId } from './markets';
import { compare, groupBySetup, stats, type Closed, type Comparison, type Series, type Stats } from './performance';

const HOUR = 3600_000;
const cache = new Map<string, { at: number; data: Series }>();

/** Guarda por algumas horas; se a fonte falhar usa o que tinha (ou nada). */
async function cached(name: string, load: () => Promise<Series>): Promise<Series> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < 6 * HOUR) return hit.data;
  try {
    const data = await load();
    cache.set(name, { at: Date.now(), data });
    return data;
  } catch (e) { console.error('desempenho', name, (e as Error).message); return hit?.data ?? []; }
}

const get = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (!r.ok) throw new Error(`resposta ${r.status}`);
  return r.json();
};

/** CDI diário do Banco Central (série 12). Pede sempre a mesma janela de 5 anos, sem revelar as datas das operações. */
const loadCdi = () => cached('cdi', async () => {
  const br = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
  const now = new Date(), from = new Date(now.getTime() - 5 * 365 * 86400_000);
  const base = process.env.CDI_URL ?? 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados';
  const rows: { data: string; valor: string }[] = await get(`${base}?formato=json&dataInicial=${br(from)}&dataFinal=${br(now)}`);
  return rows.map((r) => [r.data.split('/').reverse().join('-'), Number(r.valor)] as [string, number]);
});

const loadIbov = () => cached('ibov', async () =>
  (await get(`${process.env.QUOTES_URL ?? 'http://quotes:8000'}/history?symbol=${encodeURIComponent('^BVSP')}`)).closes as Series);

export type Report = {
  open: number;
  currencies: { currency: string; total: Stats; setups: { setup: string; stats: Stats }[]; comparison: Comparison | null }[];
};

export async function performanceReport(userId: number): Promise<Report> {
  const { rows } = await pool.query(
    `SELECT market, symbol, setup, qty, status, entry_time AS "entryTime", entry_price AS "entryPrice", exit_time AS "exitTime", exit_price AS "exitPrice",
            initial_stop AS "initialStop", stop_late AS "stopLate", stop_widened AS "stopWidened"
       FROM journal WHERE user_id=$1 AND kind='real' AND status IN ('open','closed')`, [userId]);
  const byCurrency = new Map<string, Closed[]>();
  for (const r of rows as (Closed & { market: MarketId; status: string })[]) {
    if (r.status !== 'closed') continue;
    const quote = r.market === 'b3' ? 'BRL' : splitPair(r.symbol).quote;
    const currency = quote === 'BRL' ? 'R$' : quote;
    (byCurrency.get(currency) ?? byCurrency.set(currency, []).get(currency)!).push(r);
  }
  // CDI e Ibovespa só fazem sentido para o que foi em reais
  const reais = byCurrency.get('R$');
  const [cdi, ibov] = reais ? await Promise.all([loadCdi(), loadIbov()]) : [[], []];
  return {
    open: rows.filter((r) => r.status === 'open').length,
    currencies: [...byCurrency].map(([currency, list]) => ({
      currency, total: stats(list), setups: groupBySetup(list), comparison: currency === 'R$' ? compare(list, cdi, ibov) : null,
    })),
  };
}
