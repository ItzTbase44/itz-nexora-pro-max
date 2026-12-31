ALTER TABLE webhook_inbox ADD COLUMN last_attempt_at TEXT NOT NULL DEFAULT (datetime('now'));
CREATE INDEX webhook_inbox_recovery ON webhook_inbox(state, attempts, last_attempt_at);
