CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  telegram_chat_id TEXT,
  signal_bells JSONB NOT NULL DEFAULT '[]',   -- antigo (um sino por indicador); só serve para migrar
  signal_bell BOOLEAN DEFAULT false,          -- avisar sinais no navegador e no Telegram
  daily_summary BOOLEAN NOT NULL DEFAULT true, -- resumo diário pelo Telegram
  strategy_seed INT NOT NULL DEFAULT 0,        -- versão do catálogo de estratégias que já entrou na biblioteca
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Perfil = aba do usuário (ativo, timeframe e indicadores escolhidos)
CREATE TABLE profiles (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  market TEXT NOT NULL DEFAULT 'b3',   -- 'b3' | 'binance'
  symbol TEXT NOT NULL DEFAULT 'PETR4',
  timeframe TEXT NOT NULL DEFAULT '1d',
  indicators JSONB NOT NULL DEFAULT '[]',
  position INT NOT NULL DEFAULT 0
);

-- Alerta por usuário, entregue via Telegram pelo worker
CREATE TABLE alerts (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market TEXT NOT NULL DEFAULT 'b3',
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL DEFAULT '1d',
  kind TEXT NOT NULL,            -- 'price_above' | 'price_below' | 'rsi_above' | 'rsi_below'
  value DOUBLE PRECISION NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  last_fired_at TIMESTAMPTZ
);

-- Cache de candles (hypertable). Ainda não usado no esqueleto; ver docs/arquitetura.md
CREATE TABLE candles (
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  ts TIMESTAMPTZ NOT NULL,
  open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION,
  close DOUBLE PRECISION, volume DOUBLE PRECISION,
  PRIMARY KEY (symbol, timeframe, ts)
);
SELECT create_hypertable('candles', 'ts');

-- Sinais já avisados (evita repetir o mesmo sinal: indicador + candle + direção)
CREATE TABLE signal_sent (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- Notícias coletadas (symbol '' = notícias gerais do mercado). Ficam guardadas para medir a reação do preço.
CREATE TABLE news (
  id SERIAL PRIMARY KEY, market TEXT NOT NULL, symbol TEXT NOT NULL DEFAULT '', url TEXT NOT NULL,
  title TEXT NOT NULL, source TEXT, source_url TEXT, kind TEXT NOT NULL, category TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL, date_only BOOLEAN NOT NULL DEFAULT false, fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (market, symbol, url)
);
CREATE INDEX news_feed ON news (market, symbol, published_at DESC);
CREATE TABLE news_sync (
  market TEXT NOT NULL, symbol TEXT NOT NULL, synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (market, symbol)
);

-- Sino de notícias por papel; "since" evita avisar o que já existia quando o sino foi ligado
CREATE TABLE news_bells (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market TEXT NOT NULL, symbol TEXT NOT NULL, facts BOOLEAN NOT NULL DEFAULT true, categories JSONB NOT NULL DEFAULT '[]',
  since TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, market, symbol)
);

CREATE TABLE journal (
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, market TEXT NOT NULL, env TEXT NOT NULL DEFAULT 'production', symbol TEXT NOT NULL, timeframe TEXT, indicator TEXT, exit_rule TEXT,
  stop_loss DOUBLE PRECISION, stop_gain DOUBLE PRECISION, capital DOUBLE PRECISION, risk_pct DOUBLE PRECISION, step DOUBLE PRECISION,
  ref_time DOUBLE PRECISION, note TEXT, status TEXT NOT NULL, reason TEXT,
  signal_time DOUBLE PRECISION, entry_time DOUBLE PRECISION, entry_price DOUBLE PRECISION, qty DOUBLE PRECISION,
  exit_time DOUBLE PRECISION, exit_price DOUBLE PRECISION, last_price DOUBLE PRECISION,
  initial_stop DOUBLE PRECISION, stop_late BOOLEAN NOT NULL DEFAULT false, stop_widened BOOLEAN NOT NULL DEFAULT false, setup TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- Última vez que cada tarefa (e o backup) deu certo; o vigia avisa quando uma para
CREATE TABLE heartbeats (name TEXT PRIMARY KEY, ok_at TIMESTAMPTZ, detail TEXT, alerted_at TIMESTAMPTZ);

-- Diário oficial de todos os papéis da B3 (preços nominais), em pedaços de um ano (os antigos são comprimidos), e o resultado da
-- última varredura de sinais. kind: A ação ou unit, F fundo (ETF, FII, Fiagro), B BDR, X outros (lib/cotahist.ts).
CREATE TABLE IF NOT EXISTS scan_daily (
  symbol TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL, open DOUBLE PRECISION, high DOUBLE PRECISION, low DOUBLE PRECISION,
  close DOUBLE PRECISION, volume DOUBLE PRECISION, financial DOUBLE PRECISION, dismes INT, kind TEXT NOT NULL DEFAULT 'A',
  PRIMARY KEY (symbol, ts));
CREATE INDEX IF NOT EXISTS scan_daily_ts ON scan_daily (ts);
SELECT create_hypertable('scan_daily', 'ts', chunk_time_interval => interval '365 days', create_default_indexes => false);
ALTER TABLE scan_daily SET (timescaledb.compress, timescaledb.compress_segmentby='symbol', timescaledb.compress_orderby='ts');
-- since: ano mais antigo já carregado; liquid: papéis e período do universo do teste de estratégias (lib/scan-store.ts)
CREATE TABLE IF NOT EXISTS scan_state (
  id INT PRIMARY KEY, day TIMESTAMPTZ, computed_at TIMESTAMPTZ,
  status TEXT, scanned INT NOT NULL DEFAULT 0, items JSONB NOT NULL DEFAULT '[]', since INT, liquid JSONB);
-- Troca de código (EMBR3 virou EMBJ3): de qual código o papel veio e desde quando
CREATE TABLE IF NOT EXISTS b3_codes (symbol TEXT NOT NULL, previous TEXT NOT NULL, since TIMESTAMPTZ NOT NULL, PRIMARY KEY (symbol, since));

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
  template TEXT, note TEXT, -- de qual estratégia pronta veio (lib/strategy-catalog.ts) e a ideia, escrita por quem criou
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

CREATE TABLE robots (
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market TEXT NOT NULL, env TEXT NOT NULL DEFAULT 'production', symbol TEXT NOT NULL, timeframe TEXT NOT NULL, indicator TEXT,
  strategy_id INT REFERENCES strategies(id) ON DELETE SET NULL, strategy_name TEXT, strategy_def JSONB, -- cópia das regras do dia em que foi ligado
  capital DOUBLE PRECISION NOT NULL, stop_pct DOUBLE PRECISION, gain_pct DOUBLE PRECISION, step DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'running', state JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), stopped_at TIMESTAMPTZ);
