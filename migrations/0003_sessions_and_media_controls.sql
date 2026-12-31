CREATE TABLE web_sessions (
  token_hash TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE INDEX web_sessions_expiry ON web_sessions(expires_at);

ALTER TABLE tenant_settings ADD COLUMN media_ingest_enabled INTEGER NOT NULL DEFAULT 0
  CHECK (media_ingest_enabled IN (0, 1));
ALTER TABLE tenant_settings ADD COLUMN media_redistribution_enabled INTEGER NOT NULL DEFAULT 0
  CHECK (media_redistribution_enabled IN (0, 1));

CREATE TABLE media_favorites (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL,
  media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, telegram_user_id, media_id)
);
