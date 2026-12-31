import { pool } from './db';
import { SEED_ASSETS } from './seed-assets';

/**
 * Migração idempotente executada uma vez por processo (web e worker).
 * Serve para bancos já criados antes destas tabelas existirem; o init.sql cobre instalações novas.
 * Um advisory lock evita corrida entre web e worker subindo ao mesmo tempo.
 */
const g = globalThis as any;

async function run() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS candles (
        symbol TEXT NOT NULL, timeframe TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL,
        open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION,
        close DOUBLE PRECISION, volume DOUBLE PRECISION,
        PRIMARY KEY (symbol, timeframe, ts));
      CREATE TABLE IF NOT EXISTS candle_sync (
        symbol TEXT NOT NULL, timeframe TEXT NOT NULL, synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (symbol, timeframe));
      ALTER TABLE candle_sync ADD COLUMN IF NOT EXISTS gap_checked_at TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS assets (
        symbol TEXT PRIMARY KEY, name TEXT NOT NULL);
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS market TEXT NOT NULL DEFAULT 'b3';
      ALTER TABLE alerts ADD COLUMN IF NOT EXISTS market TEXT NOT NULL DEFAULT 'b3';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS signal_bells JSONB NOT NULL DEFAULT '[]';
      -- sino único: nasce ligado para quem tinha algum dos sinos antigos (um por indicador)
      ALTER TABLE users ADD COLUMN IF NOT EXISTS signal_bell BOOLEAN;
      UPDATE users SET signal_bell = jsonb_array_length(signal_bells) > 0 WHERE signal_bell IS NULL;
      ALTER TABLE users ALTER COLUMN signal_bell SET DEFAULT false;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_summary BOOLEAN NOT NULL DEFAULT true;
      CREATE TABLE IF NOT EXISTS signal_sent (
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL, sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, key));
      CREATE TABLE IF NOT EXISTS news (
        id SERIAL PRIMARY KEY, market TEXT NOT NULL, symbol TEXT NOT NULL DEFAULT '', url TEXT NOT NULL,
        title TEXT NOT NULL, source TEXT, kind TEXT NOT NULL, category TEXT NOT NULL,
        published_at TIMESTAMPTZ NOT NULL, date_only BOOLEAN NOT NULL DEFAULT false, fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (market, symbol, url));
      ALTER TABLE news ADD COLUMN IF NOT EXISTS source_url TEXT;
      CREATE INDEX IF NOT EXISTS news_feed ON news (market, symbol, published_at DESC);
      CREATE TABLE IF NOT EXISTS news_sync (
        market TEXT NOT NULL, symbol TEXT NOT NULL, synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (market, symbol));
      CREATE TABLE IF NOT EXISTS news_bells (
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        market TEXT NOT NULL, symbol TEXT NOT NULL, facts BOOLEAN NOT NULL DEFAULT true, categories JSONB NOT NULL DEFAULT '[]',
        since TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, market, symbol));
      CREATE TABLE IF NOT EXISTS journal (
        id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, market TEXT NOT NULL, env TEXT NOT NULL DEFAULT 'production', symbol TEXT NOT NULL, timeframe TEXT, indicator TEXT, exit_rule TEXT,
        stop_loss DOUBLE PRECISION, stop_gain DOUBLE PRECISION, capital DOUBLE PRECISION, risk_pct DOUBLE PRECISION, step DOUBLE PRECISION,
        ref_time DOUBLE PRECISION, note TEXT, status TEXT NOT NULL, reason TEXT,
        signal_time DOUBLE PRECISION, entry_time DOUBLE PRECISION, entry_price DOUBLE PRECISION, qty DOUBLE PRECISION,
        exit_time DOUBLE PRECISION, exit_price DOUBLE PRECISION, last_price DOUBLE PRECISION,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now());
      -- desempenho: o stop que valia na entrada (o stop_loss pode mudar depois) e o tipo de entrada
      ALTER TABLE journal ADD COLUMN IF NOT EXISTS initial_stop DOUBLE PRECISION;
      ALTER TABLE journal ADD COLUMN IF NOT EXISTS stop_late BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE journal ADD COLUMN IF NOT EXISTS stop_widened BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE journal ADD COLUMN IF NOT EXISTS setup TEXT;
      UPDATE journal SET initial_stop = stop_loss WHERE kind='real' AND initial_stop IS NULL AND stop_loss IS NOT NULL;
      CREATE TABLE IF NOT EXISTS robots (
        id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        market TEXT NOT NULL, env TEXT NOT NULL DEFAULT 'production', symbol TEXT NOT NULL, timeframe TEXT NOT NULL, indicator TEXT NOT NULL,
        capital DOUBLE PRECISION NOT NULL, stop_pct DOUBLE PRECISION, gain_pct DOUBLE PRECISION, step DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL DEFAULT 'running', state JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), stopped_at TIMESTAMPTZ);
      CREATE TABLE IF NOT EXISTS heartbeats (name TEXT PRIMARY KEY, ok_at TIMESTAMPTZ, detail TEXT, alerted_at TIMESTAMPTZ);
      -- Diário oficial de todos os papéis da B3 (preços nominais). kind: A ação ou unit, F fundo, B BDR, X outros (lib/cotahist.ts).
      CREATE TABLE IF NOT EXISTS scan_daily (
        symbol TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL, open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION,
        close DOUBLE PRECISION, volume DOUBLE PRECISION, financial DOUBLE PRECISION, dismes INT, kind TEXT NOT NULL DEFAULT 'A',
        PRIMARY KEY (symbol, ts));
      ALTER TABLE scan_daily ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'A';
      CREATE INDEX IF NOT EXISTS scan_daily_ts ON scan_daily (ts);
      CREATE TABLE IF NOT EXISTS scan_state (
        id INT PRIMARY KEY, day TIMESTAMPTZ, computed_at TIMESTAMPTZ,
        status TEXT, scanned INT NOT NULL DEFAULT 0, items JSONB NOT NULL DEFAULT '[]');
      -- since: ano mais antigo já carregado; liquid: papéis e período do universo do teste de estratégias (lib/scan-store.ts)
      ALTER TABLE scan_state ADD COLUMN IF NOT EXISTS since INT;
      ALTER TABLE scan_state ADD COLUMN IF NOT EXISTS liquid JSONB;
      -- event: bonificação (B) ou cisão (C), marcada pela B3. Num banco que já tinha o diário, o worker relê todos os anos para preencher.
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_name='scan_daily' AND column_name='event') THEN
          ALTER TABLE scan_daily ADD COLUMN event TEXT;
          UPDATE scan_state SET since=NULL;
        END IF;
      END $$;
      -- Troca de código (EMBR3 virou EMBJ3): de qual código o papel veio e desde quando
      CREATE TABLE IF NOT EXISTS b3_codes (symbol TEXT NOT NULL, previous TEXT NOT NULL, since TIMESTAMPTZ NOT NULL, PRIMARY KEY (symbol, since));
      -- volume médio por dia, para a busca mostrar antes os mais negociados
      ALTER TABLE assets ADD COLUMN IF NOT EXISTS financial DOUBLE PRECISION;
      -- Ponte do Profit (RTD): última cotação de cada papel e candles de 1 minuto montados com elas.
      -- qty/fin/trades são acumulados do dia no fim do minuto (o volume do minuto é a diferença).
      CREATE TABLE IF NOT EXISTS live_quotes (
        symbol TEXT PRIMARY KEY, price DOUBLE PRECISION NOT NULL,
        open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION, prev_close DOUBLE PRECISION,
        qty DOUBLE PRECISION, fin DOUBLE PRECISION, trades DOUBLE PRECISION,
        trade_time TIMESTAMPTZ, received_at TIMESTAMPTZ NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS rtd_minute (
        symbol TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL,
        open DOUBLE PRECISION NOT NULL, high DOUBLE PRECISION NOT NULL, low DOUBLE PRECISION NOT NULL, close DOUBLE PRECISION NOT NULL,
        qty DOUBLE PRECISION, fin DOUBLE PRECISION, trades DOUBLE PRECISION,
        PRIMARY KEY (symbol, ts));
      -- Papéis que a ponte acompanha: a lista de RTD do próprio Profit. refused: o Profit respondeu "Ativo Inválido".
      CREATE TABLE IF NOT EXISTS bridge_symbols (
        symbol TEXT PRIMARY KEY, refused BOOLEAN NOT NULL DEFAULT false, since TIMESTAMPTZ NOT NULL DEFAULT now());
      -- Candles de 5 minutos das ações mais negociadas, guardados para sempre (lib/intraday-store.ts). Preços nominais do yfinance,
      -- conferidos com o arquivo da B3. REAL basta para preço em centavos e ocupa a metade.
      CREATE TABLE IF NOT EXISTS intraday_5m (
        symbol TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
        volume DOUBLE PRECISION NOT NULL, PRIMARY KEY (symbol, ts));
      -- Último acerto e último erro de cada fonte de dados (yfinance, brapi, Binance), para a barra de status.
      CREATE TABLE IF NOT EXISTS source_health (
        source TEXT PRIMARY KEY, ok_at TIMESTAMPTZ, err_at TIMESTAMPTZ, err_msg TEXT);
      -- Valores do dia que o próprio Profit informa (ABE, MAX, MIN, ULT, QTT...), lidos depois do fechamento: o dado "oficial" do dia.
      CREATE TABLE IF NOT EXISTS rtd_daily (
        symbol TEXT NOT NULL, day DATE NOT NULL,
        open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION, close DOUBLE PRECISION NOT NULL,
        qty DOUBLE PRECISION, fin DOUBLE PRECISION, trades DOUBLE PRECISION, prev_close DOUBLE PRECISION,
        captured_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (symbol, day));
      -- Resultado da conferência diária dos dados do Profit (lib/data-check.ts).
      CREATE TABLE IF NOT EXISTS data_check (
        day DATE NOT NULL, symbol TEXT NOT NULL, kind TEXT NOT NULL, verdict TEXT NOT NULL,
        detail TEXT NOT NULL, metrics JSONB NOT NULL DEFAULT '{}', checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (day, symbol, kind));
      -- Estratégias (passos de condições, lib/strategy.ts), cada teste no histórico (guardado mesmo se a estratégia for apagada: é o
      -- registro de tudo o que foi testado) e os avisos no Telegram por papel e timeframe.
      CREATE TABLE IF NOT EXISTS strategies (
        id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL, def JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS strategy_tests (
        id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        strategy_id INT REFERENCES strategies(id) ON DELETE SET NULL,
        name TEXT NOT NULL, def_hash TEXT NOT NULL, def JSONB NOT NULL, mode TEXT NOT NULL, market TEXT, symbol TEXT, timeframe TEXT NOT NULL,
        verdict TEXT NOT NULL, result JSONB NOT NULL, tested_at TIMESTAMPTZ NOT NULL DEFAULT now());
      CREATE INDEX IF NOT EXISTS strategy_tests_strategy ON strategy_tests (strategy_id, tested_at DESC);
      CREATE TABLE IF NOT EXISTS strategy_alerts (
        id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        strategy_id INT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
        market TEXT NOT NULL, symbol TEXT NOT NULL, timeframe TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (strategy_id, market, symbol, timeframe));
      -- template: de qual estratégia pronta veio (lib/strategy-catalog.ts); note: a ideia, escrita por quem criou
      ALTER TABLE strategies ADD COLUMN IF NOT EXISTS template TEXT;
      ALTER TABLE strategies ADD COLUMN IF NOT EXISTS note TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS strategy_seed INT NOT NULL DEFAULT 0;
      -- robô de estratégia: guarda a cópia das regras do dia em que foi ligado
      ALTER TABLE robots ALTER COLUMN indicator DROP NOT NULL;
      ALTER TABLE robots ADD COLUMN IF NOT EXISTS strategy_id INT REFERENCES strategies(id) ON DELETE SET NULL;
      ALTER TABLE robots ADD COLUMN IF NOT EXISTS strategy_name TEXT;
      ALTER TABLE robots ADD COLUMN IF NOT EXISTS strategy_def JSONB;
      CREATE TABLE IF NOT EXISTS exchange_credentials (
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        exchange TEXT NOT NULL, env TEXT NOT NULL,
        api_key TEXT NOT NULL, secret_enc TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, exchange, env));
      CREATE TABLE IF NOT EXISTS order_log (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        exchange TEXT NOT NULL, env TEXT NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL, type TEXT NOT NULL,
        quantity TEXT, price TEXT, mode TEXT NOT NULL, ok BOOLEAN NOT NULL, result JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now());`);
    // sem TimescaleDB, as três ficam como tabelas comuns
    try { await client.query("SELECT create_hypertable('candles','ts', if_not_exists => true)"); } catch { /* idem */ }
    for (const [table, days] of [['scan_daily', 365], ['intraday_5m', 30]]) {
      try {
        await client.query(`SELECT create_hypertable('${table}','ts', chunk_time_interval => interval '${days} days', create_default_indexes => false, migrate_data => true, if_not_exists => true)`);
        const { rows: on } = await client.query('SELECT compression_enabled AS yes FROM timescaledb_information.hypertables WHERE hypertable_name=$1', [table]);
        if (!on[0]?.yes) await client.query(`ALTER TABLE ${table} SET (timescaledb.compress, timescaledb.compress_segmentby='symbol', timescaledb.compress_orderby='ts')`);
      } catch (e) { console.error(table, 'sem compressão:', (e as Error).message); }
    }
    // bancos que já tinham a lista de ativos recebem o índice (a semente abaixo só roda em banco vazio)
    await client.query("INSERT INTO assets(symbol,name) VALUES ('^BVSP','Ibovespa (índice)') ON CONFLICT DO NOTHING");
    const { rows } = await client.query('SELECT count(*)::int AS n FROM assets');
    if (rows[0].n <= 1) {
      await client.query(
        'INSERT INTO assets(symbol,name) SELECT * FROM unnest($1::text[],$2::text[]) ON CONFLICT DO NOTHING',
        [SEED_ASSETS.map((a) => a[0]), SEED_ASSETS.map((a) => a[1])]);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
}

export function ensureSchema(): Promise<void> {
  if (!g.__schemaReady) g.__schemaReady = run().catch((e) => { g.__schemaReady = undefined; throw e; });
  return g.__schemaReady;
}
