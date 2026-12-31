/**
 * Diário de todos os papéis da B3 (tabela scan_daily: ações, units, ETFs, FIIs, Fiagros e BDRs), tirado dos arquivos oficiais, e o que
 * sai dele: a varredura, as trocas de código e o universo do teste de estratégias. Só o worker escreve. A carga vai do ano mais novo ao
 * mais antigo (scan_state.since): o app já serve enquanto ela corre e, interrompida, ela continua do ano em que parou.
 */
import { previousCode, related, type Edge, type Link } from './b3-codes';
import { dailyRows } from './b3-daily';
import { nameOf, parseDaily, type DailyRow } from './cotahist';
import { historyFrom, readB3Zip } from './cotahist-import';
import { pool } from './db';
import { isTradingDay, lastSessionEnd } from './market';
import { MIN_CANDLES, MIN_FINANCIAL, scanSymbol, type ScanItem } from './scan';
import { UNIVERSE } from './strategy-test';

const DAY = 86400;
const GAP_DAYS = 40; // parado há mais que isso: recarrega pelo arquivo anual em vez de dia a dia
const BATCH = 5000;
const COLUMNS = ['symbol', 'time', 'open', 'high', 'low', 'close', 'volume', 'financial', 'dismes', 'kind', 'event'] as const;
const yearOf = (t: number) => new Date((t - 3 * 3600) * 1000).getUTCFullYear(); // de Brasília

export type ScanResult = {
  day: number | null; computedAt: number | null; status: string | null; scanned: number; items: ScanItem[];
};

// ---------------------------------------------------------------------------------------------------- carga

/**
 * Lê um arquivo da B3 e troca na tabela os dias que ele traz, numa transação só: se ele vier incompleto, fica o que havia. `year`: o
 * arquivo completa esse ano. Devolve quantas linhas guardou; null = o arquivo não existe (ainda não saiu, ou não houve pregão).
 */
async function load(file: string, year?: number, names = true): Promise<number | null> {
  const db = await pool.connect(), name = new Map<string, string>();
  let part: DailyRow[] = [];
  const flush = async () => {
    const rows = part;
    part = [];
    await db.query(
      `INSERT INTO fresh SELECT s,to_timestamp(t),o,h,l,c,v,f,d,k,e
         FROM unnest($1::text[],$2::float8[],$3::float8[],$4::float8[],$5::float8[],$6::float8[],$7::float8[],$8::float8[],$9::int[],$10::text[],$11::text[]) AS x(s,t,o,h,l,c,v,f,d,k,e)`,
      COLUMNS.map((k) => rows.map((r) => r[k])));
  };
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL timescaledb.max_tuples_decompressed_per_dml_transaction = 0'); // recarregar um ano já comprimido
    await db.query('CREATE TEMP TABLE fresh(symbol TEXT, ts TIMESTAMPTZ, open FLOAT8, high FLOAT8, low FLOAT8, close FLOAT8, volume FLOAT8, financial FLOAT8, dismes INT, kind TEXT, event TEXT) ON COMMIT DROP');
    const found = await readB3Zip(file, (line) => {
      const r = parseDaily(line);
      if (!r) return;
      if (names) name.set(r.symbol, nameOf(line, r.kind));
      if (part.push(r) >= BATCH) return flush();
    });
    let n: number | null = null;
    if (found) {
      await flush();
      const got = (await db.query('SELECT count(*)::int AS n, extract(epoch from min(ts))::float8 AS first, extract(epoch from max(ts))::float8 AS last FROM fresh')).rows[0];
      n = got.n;
      await db.query('DELETE FROM scan_daily WHERE ts BETWEEN to_timestamp($1) AND to_timestamp($2)', [got.first, got.last]);
      // em ordem de papel: as linhas de cada um ficam juntas no disco
      await db.query('INSERT INTO scan_daily(symbol,ts,open,high,low,close,volume,financial,dismes,kind,event) SELECT DISTINCT ON (symbol,ts) * FROM fresh ORDER BY symbol, ts, kind');
      if (year) await db.query('UPDATE scan_state SET since=least(since,$1) WHERE id=1', [year]);
      if (names) await db.query('INSERT INTO assets(symbol,name) SELECT * FROM unnest($1::text[],$2::text[]) ON CONFLICT (symbol) DO NOTHING', [[...name.keys()], [...name.values()]]);
    }
    await db.query(found ? 'COMMIT' : 'ROLLBACK');
    db.release();
    return n;
  } catch (e) {
    await db.query('ROLLBACK').then(() => db.release(), () => db.release(true)); // conexão perdida: não volta para o conjunto
    throw e;
  }
}

export const setScanStatus = (status: string | null) => pool.query(
  'INSERT INTO scan_state(id,status) VALUES (1,$1) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status', [status]);

type Span = { first: number | null; last: number | null };
/** O primeiro e o último pregão guardados. */
const stored = async (): Promise<Span> => (await pool.query('SELECT extract(epoch from min(ts))::float8 AS first, extract(epoch from max(ts))::float8 AS last FROM scan_daily')).rows[0];

/** Carrega um ano inteiro. false: é o ano atual, e o arquivo dele ainda não existe (primeiros dias de janeiro). */
async function loadYear(y: number, from: number, now: number): Promise<boolean> {
  const year = yearOf(now);
  await setScanStatus(`carregando o histórico da B3: ano ${y} (${year - y + 1} de ${year - from + 1})`);
  const rows = await load(`COTAHIST_A${y}.ZIP`, y, y >= year - 1); // os nomes, só de quem ainda negocia
  if (rows == null && y < year) throw new Error(`a B3 não tem o arquivo de ${y}`);
  if (rows != null) console.log(`diário da B3: ${y} carregado (${rows} linhas)`);
  return rows != null;
}

/** Pregões depois do último guardado, um arquivo pequeno por dia. */
async function catchUp(now: number) {
  for (let t = (await stored()).last! + DAY; t <= now; t += DAY) {
    if (!isTradingDay(t + 12 * 3600) || t + 18 * 3600 > now) continue; // t é 00:00 de Brasília
    const d = new Date(t * 1000).toISOString().slice(0, 10).split('-');
    await load(`COTAHIST_D${d[2]}${d[1]}${d[0]}.ZIP`);
  }
}

/** Os anos que faltam, do mais novo ao mais antigo. Comprime no caminho: assim o banco não precisa de memória para todos de uma vez. true: leu algum. */
async function deepen(from: number, now: number): Promise<boolean> {
  const since: number | null = (await pool.query('SELECT since FROM scan_state WHERE id=1')).rows[0].since, first = (since ?? yearOf(now) + 1) - 1;
  for (let y = first; y >= from; y--) { await loadYear(y, from, now); await pack(from); }
  return first >= from;
}

/**
 * Comprime os pedaços da tabela que não mudam mais (de uns 50 MB por ano para 10): os encerrados há meses que não esperam linhas do
 * próximo ano a carregar. Num pedaço já comprimido não muda nada, a não ser que um ano relido tenha deixado linhas soltas nele. Sem
 * TimescaleDB, não há o que fazer.
 */
async function pack(from: number) {
  const chunks: string[] = await pool.query(
    `SELECT format('%I.%I', chunk_schema, chunk_name) AS chunk FROM timescaledb_information.chunks, scan_state
      WHERE hypertable_name='scan_daily' AND range_end < now() - interval '90 days'
        AND (since <= $1 OR range_start >= make_date(since,1,1)) ORDER BY range_start`, [from]).then((r) => r.rows.map((x) => x.chunk), () => []);
  for (const c of chunks) await pool.query('SELECT compress_chunk($1::regclass, if_not_compressed => true)', [c]);
}

// ---------------------------------------------------------------------------------------------------- o que sai dos dados

/** Muda quando muda a conta das trocas de código ou do universo: o que está guardado é refeito inteiro na passada seguinte. */
const RULES = 2;
const AWAY_DAYS = 45;
/** Um código, da estreia ao último pregão. Uma ação que some por semanas e volta conta como outra vida do código. */
type Life = { symbol: string; kind: Edge['kind']; first: number; last: number; /** Voltou depois de meses fora. */ back: boolean; /** Ainda volta depois. */ returns: boolean };

/** Procura de qual código veio cada papel que estreou depois de `fromS` (EMBR3 → EMBJ3) e põe as trocas no lugar das que havia. */
async function findCodes(fromS: number) {
  const codes: Omit<Life, 'back' | 'returns'>[] = (await pool.query(
    `SELECT symbol, min(kind) AS kind, extract(epoch from min(ts))::float8 AS first, extract(epoch from max(ts))::float8 AS last FROM scan_daily GROUP BY symbol`)).rows;
  const away: { symbol: string; from: number; to: number }[] = (await pool.query(
    `WITH a AS (SELECT symbol, ts, lag(ts) OVER (PARTITION BY symbol ORDER BY ts) AS before FROM scan_daily WHERE symbol IN (SELECT symbol FROM scan_daily WHERE kind='A'))
     SELECT symbol, extract(epoch from before)::float8 AS from, extract(epoch from ts)::float8 AS to FROM a WHERE ts - before > interval '${AWAY_DAYS} days' ORDER BY symbol, ts`)).rows;
  const gaps = new Map<string, typeof away>();
  for (const x of away) (gaps.get(x.symbol) ?? gaps.set(x.symbol, []).get(x.symbol)!).push(x);
  const lives = codes.flatMap((c): Life[] => {
    const g = gaps.get(c.symbol) ?? [];
    return [...g, null].map((x, i) => ({ ...c, first: i ? g[i - 1].to : c.first, last: x?.from ?? c.last, back: i > 0, returns: x != null }));
  });
  const days: number[] = (await pool.query(
    `SELECT DISTINCT extract(epoch from ts)::float8 AS t FROM scan_daily WHERE ts > to_timestamp($1) - interval '15 days' ORDER BY 1`, [fromS])).rows.map((r) => r.t);
  const before = new Map(days.map((t, i) => [t, days[i - 1]])), ended = new Map<number, Life[]>();
  for (const l of lives) (ended.get(l.last) ?? ended.set(l.last, []).get(l.last)!).push(l);
  const edge = async (l: Life, first: boolean): Promise<Edge> => {
    const { rows } = await pool.query(
      `SELECT kind, open, close, financial FROM scan_daily WHERE symbol=$1 AND ts ${first ? '>=' : '<='} to_timestamp($2) ORDER BY ts ${first ? '' : 'DESC'} LIMIT 20`, [l.symbol, first ? l.first : l.last]);
    return { symbol: l.symbol, middle: first ? l.back : l.returns, kind: rows[0].kind, price: first ? rows[0].open : rows[0].close, financial: rows.reduce((a, r) => a + r.financial, 0) / rows.length };
  };
  const found: Link[] = [];
  for (const l of lives) {
    const near = l.first > fromS ? (ended.get(before.get(l.first)!) ?? []).filter((e) => related(e, l)) : [];
    const previous = near.length ? previousCode(await edge(l, true), await Promise.all(near.map((e) => edge(e, false)))) : null;
    if (previous) found.push({ symbol: l.symbol, previous, since: l.first });
  }
  // o código que virou outro e voltou sem vir de nenhum: é de outra empresa, e a série dela começa ali
  const older: Link[] = (await pool.query(`SELECT symbol, previous, extract(epoch from since)::float8 AS since FROM b3_codes WHERE since <= to_timestamp($1)`, [fromS])).rows;
  for (const l of lives) {
    if (!l.back || l.first <= fromS || found.some((f) => f.symbol === l.symbol && f.since === l.first)) continue;
    if ([...older, ...found].some((f) => f.previous === l.symbol && f.since < l.first)) found.push({ symbol: l.symbol, previous: '', since: l.first });
  }
  await pool.query(
    `WITH new AS (SELECT * FROM unnest($2::text[],$3::text[],$4::float8[]) AS x(symbol,previous,since)),
          old AS (DELETE FROM b3_codes c WHERE since > to_timestamp($1) AND NOT EXISTS (SELECT 1 FROM new WHERE new.symbol=c.symbol AND to_timestamp(new.since)=c.since))
     INSERT INTO b3_codes(symbol,previous,since) SELECT symbol, previous, to_timestamp(since) FROM new ON CONFLICT (symbol,since) DO UPDATE SET previous=EXCLUDED.previous`,
    [fromS, found.map((l) => l.symbol), found.map((l) => l.previous), found.map((l) => l.since)]);
}

/** Universo do teste de estratégias: o período que a base cobre e as ações que já estiveram entre as mais negociadas de algum dia. */
export type Liquid = { from: number; to: number; symbols: string[]; rules?: number };
const SPARE = 10; // folga sobre as 50 de cada dia: quem decide a lista exata é buildUniverse

async function findLiquid(): Promise<Liquid> {
  const span = await stored();
  const { rows } = await pool.query(
    `WITH d AS (SELECT symbol, ts, sum(financial) OVER (PARTITION BY symbol ORDER BY ts ROWS 19 PRECEDING) AS f, row_number() OVER (PARTITION BY symbol ORDER BY ts) AS n
                  FROM scan_daily WHERE kind='A' AND ts <= to_timestamp($3)),
          r AS (SELECT symbol, row_number() OVER (PARTITION BY ts ORDER BY f DESC) AS k FROM d WHERE n >= $1)
     SELECT DISTINCT symbol FROM r WHERE k <= $2 ORDER BY 1`, [UNIVERSE.minCandles, UNIVERSE.top + SPARE, span.last]);
  const liquid = { from: span.first!, to: span.last!, symbols: rows.map((r) => r.symbol as string), rules: RULES };
  await pool.query('UPDATE scan_state SET liquid=$1 WHERE id=1', [JSON.stringify(liquid)]);
  return liquid;
}

/** O universo guardado pelo worker. null: ainda não há diário da B3. */
export async function readLiquid(): Promise<Liquid | null> {
  return (await pool.query('SELECT liquid FROM scan_state WHERE id=1')).rows[0]?.liquid ?? null;
}

/** A varredura do dia: quem deu sinal, entre as ações que negociam o bastante. */
async function compute(day: number) {
  const symbols = (await pool.query(
    `SELECT symbol FROM scan_daily WHERE ts > to_timestamp($1) - interval '45 days' AND kind='A'
      GROUP BY symbol HAVING max(ts)=to_timestamp($1) AND sum(financial)/20 >= $2`, [day, MIN_FINANCIAL / 2])).rows.map((r) => r.symbol);
  const items: ScanItem[] = [];
  let scanned = 0;
  for (const symbol of symbols) {
    const { rows } = await dailyRows(symbol);
    if (rows.length >= MIN_CANDLES) scanned++;
    const item = scanSymbol(rows, day);
    if (item) items.push(item);
    await new Promise((r) => setImmediate(r)); // não prende o worker
  }
  await pool.query('UPDATE scan_state SET day=to_timestamp($1), computed_at=now(), status=NULL, scanned=$2, items=$3 WHERE id=1',
    [day, scanned, JSON.stringify(items)]);
  console.log(`varredura: ${items.length} papéis com sinal entre ${scanned}`);
}

/** `codesFrom`: de quando para cá procurar trocas de código. */
async function derive(day: number, codesFrom: number) {
  await setScanStatus('calculando os sinais');
  await findCodes(codesFrom);
  await findLiquid();
  await pool.query(`UPDATE assets a SET financial=(SELECT sum(d.financial)/20 FROM scan_daily d WHERE d.symbol=a.symbol AND d.ts > to_timestamp($1) - interval '30 days')`, [day]);
  await compute(day);
}

/** Atualiza os dados e, se houver pregão novo ou mais história, o que sai deles. Lança erro se os dados ficarem para trás. */
export async function updateScan(from = historyFrom(), now = Date.now() / 1000): Promise<void> {
  if (!from) return;
  await setScanStatus(null);
  const done = (await pool.query(`SELECT extract(epoch from day)::float8 AS day FROM scan_state WHERE id=1`)).rows[0].day, year = yearOf(now), { last } = await stored();
  // instalação nova: primeiro o ano atual (ou o anterior, se ele ainda não começou), e o app já serve; o passado vem depois
  if (last == null) { if (!(await loadYear(year, from, now))) await loadYear(year - 1, from, now); }
  else if (now - last > GAP_DAYS * DAY) for (let y = yearOf(last); y <= year; y++) await loadYear(y, from, now);
  await catchUp(now);
  const day = (await stored()).last!, known = (await readLiquid())?.rules === RULES;
  if (done !== day || !known) await derive(day, known ? day - 40 * DAY : 0);
  const reread = await deepen(from, now);
  await pack(from);
  await setScanStatus(null);
  // a base ficou mais funda, ou foi relida: tudo o que sai dela é refeito com o histórico inteiro
  if (reread || (await readLiquid())?.from !== (await stored()).first) await derive(day, 0);
  // o arquivo sai à noite; um dia inteiro depois do pregão ele já tem de estar aqui
  if (day < lastSessionEnd(now - DAY) - DAY) throw new Error('a varredura está sem o arquivo dos últimos pregões');
}

export async function readScan(): Promise<ScanResult> {
  const r = (await pool.query(
    `SELECT extract(epoch from day)::float8 AS day, extract(epoch from computed_at)::float8 AS computed, status, scanned, items FROM scan_state WHERE id=1`)).rows[0];
  return { day: r?.day ?? null, computedAt: r?.computed ?? null, status: r?.status ?? null, scanned: r?.scanned ?? 0, items: r?.items ?? [] };
}
