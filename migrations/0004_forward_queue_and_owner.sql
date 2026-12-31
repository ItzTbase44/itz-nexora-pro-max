ALTER TABLE bulk_forward_jobs ADD COLUMN available_at TEXT NOT NULL DEFAULT (datetime('now'));

CREATE TABLE bulk_forward_items (
  job_id TEXT NOT NULL REFERENCES bulk_forward_jobs(id) ON DELETE CASCADE,
  source_message_id INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'processing', 'completed', 'failed')),
  target_message_id INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (job_id, source_message_id)
);

CREATE INDEX bulk_forward_queue ON bulk_forward_items(job_id, state, updated_at);

CREATE TABLE global_controls (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  emergency_stop INTEGER NOT NULL DEFAULT 0 CHECK (emergency_stop IN (0, 1)),
  maintenance_mode INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_mode IN (0, 1)),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO global_controls (id) VALUES (1);

CREATE TABLE ai_provider_config (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  daily_quota INTEGER NOT NULL DEFAULT 0 CHECK (daily_quota >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, provider)
);

CREATE TABLE ai_usage (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  request_id TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 1 CHECK (units > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, provider, request_id)
);
