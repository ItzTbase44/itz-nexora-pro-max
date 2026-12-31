ALTER TABLE media_reports ADD COLUMN reviewed_at TEXT;
CREATE INDEX media_reports_review_queue ON media_reports(tenant_id, state, created_at);
