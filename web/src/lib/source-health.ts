import { pool } from './db';
import { ensureSchema } from './schema';
import type { Health, SourceId } from './sources';

const last = new Map<string, number>();
const EVERY_MS = 15_000;

/**
 * Anota que uma fonte respondeu (ok) ou falhou (com o motivo). Não espera e não falha: a barra de status
 * é só informação. No máximo uma gravação a cada 15 s por fonte e tipo, para não pesar nas consultas de 5 s.
 */
export function recordSource(source: SourceId, ok: boolean, error?: string): void {
  const key = `${source}|${ok}`;
  const now = Date.now();
  if (now - (last.get(key) ?? 0) < EVERY_MS) return;
  last.set(key, now);
  ensureSchema()
    .then(() => ok
      ? pool.query(`INSERT INTO source_health(source, ok_at) VALUES ($1, now()) ON CONFLICT (source) DO UPDATE SET ok_at=now()`, [source])
      : pool.query(`INSERT INTO source_health(source, err_at, err_msg) VALUES ($1, now(), $2) ON CONFLICT (source) DO UPDATE SET err_at=now(), err_msg=$2`, [source, (error ?? 'falhou').slice(0, 300)]))
    .catch((e) => console.error('source_health', source, e.message));
}

export async function readSourceHealth(): Promise<Health> {
  await ensureSchema();
  const { rows } = await pool.query(`SELECT source, extract(epoch from ok_at)::float8 AS ok, extract(epoch from err_at)::float8 AS err, err_msg FROM source_health`);
  return Object.fromEntries(rows.map((r) => [r.source, { okAt: r.ok, errAt: r.err, error: r.err_msg }]));
}
