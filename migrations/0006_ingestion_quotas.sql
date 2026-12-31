ALTER TABLE media_items ADD COLUMN album_id TEXT;
CREATE INDEX media_items_albums ON media_items(tenant_id, album_id, created_at);

CREATE TABLE tenant_storage_usage (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  bytes_used INTEGER NOT NULL DEFAULT 0 CHECK (bytes_used >= 0),
  quota_bytes INTEGER NOT NULL DEFAULT 104857600 CHECK (quota_bytes >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
