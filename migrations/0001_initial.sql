PRAGMA foreign_keys = ON;

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted'))
);

CREATE TABLE tenant_members (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'moderator', 'member')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, telegram_user_id)
);

CREATE TABLE connected_chats (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  telegram_chat_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('group', 'supergroup', 'channel')),
  title TEXT NOT NULL,
  connected_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, telegram_chat_id)
);

CREATE TABLE webhook_inbox (
  update_id INTEGER PRIMARY KEY,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT,
  state TEXT NOT NULL DEFAULT 'received'
    CHECK (state IN ('received', 'processing', 'processed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT
);

CREATE INDEX webhook_inbox_pending ON webhook_inbox(state, received_at);

CREATE TABLE media_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_chat_id TEXT NOT NULL,
  source_message_id INTEGER NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  thumbnail_key TEXT,
  media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video', 'audio', 'document')),
  title TEXT NOT NULL,
  caption TEXT,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  duration_seconds INTEGER,
  width INTEGER,
  height INTEGER,
  access_class TEXT NOT NULL DEFAULT 'general'
    CHECK (access_class IN ('general', 'age_restricted')),
  moderation_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (moderation_state IN ('pending', 'approved', 'rejected', 'removed')),
  redistribution_permitted INTEGER NOT NULL DEFAULT 0 CHECK (redistribution_permitted IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, source_chat_id, source_message_id)
);

CREATE INDEX media_items_library ON media_items(tenant_id, moderation_state, created_at DESC);

CREATE TABLE media_access (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL,
  age_verified_at TEXT,
  consented_at TEXT,
  PRIMARY KEY (tenant_id, telegram_user_id)
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  actor_telegram_user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
