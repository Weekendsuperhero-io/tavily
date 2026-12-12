-- Block Decoder: permits and 311 cases synced from DataSF on a schedule.
CREATE TABLE IF NOT EXISTS permits (
  id TEXT PRIMARY KEY,
  permit_number TEXT NOT NULL,
  type TEXT,
  description TEXT,
  status TEXT,
  filed_date TEXT,
  issued_date TEXT,
  address TEXT,
  estimated_cost REAL,
  proposed_use TEXT,
  existing_use TEXT,
  neighborhood TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS permits_lat_lon ON permits (lat, lon);
CREATE INDEX IF NOT EXISTS permits_filed ON permits (filed_date);

CREATE TABLE IF NOT EXISTS cases311 (
  id TEXT PRIMARY KEY,
  opened TEXT,
  service TEXT,
  subtype TEXT,
  status TEXT,
  address TEXT,
  lat REAL NOT NULL,
  lon REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS cases311_lat_lon ON cases311 (lat, lon);
CREATE INDEX IF NOT EXISTS cases311_opened ON cases311 (opened);

CREATE TABLE IF NOT EXISTS sync_state (
  dataset TEXT PRIMARY KEY,
  watermark TEXT,
  last_run TEXT,
  last_rows INTEGER,
  total_runs INTEGER DEFAULT 0
);
