ALTER TABLE bulk_forward_jobs ADD COLUMN lease_id TEXT;
ALTER TABLE bulk_forward_jobs ADD COLUMN lease_until TEXT;

ALTER TABLE scheduled_posts ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scheduled_posts ADD COLUMN next_attempt_at TEXT NOT NULL DEFAULT (datetime('now'));
ALTER TABLE scheduled_posts ADD COLUMN last_error_code TEXT;

CREATE TABLE bulk_forwarded_messages (
  job_id TEXT NOT NULL REFERENCES bulk_forward_jobs(id) ON DELETE CASCADE,
  source_message_id INTEGER NOT NULL,
  target_chat_id TEXT NOT NULL,
  target_message_id INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (job_id, source_message_id)
);

CREATE TABLE scheduled_delivery_state (
  post_id TEXT PRIMARY KEY REFERENCES scheduled_posts(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued', 'processing', 'retry', 'completed', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL DEFAULT (datetime('now')),
  lease_id TEXT,
  lease_until TEXT,
  last_error_code TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX scheduled_delivery_queue ON scheduled_delivery_state(state, available_at);
