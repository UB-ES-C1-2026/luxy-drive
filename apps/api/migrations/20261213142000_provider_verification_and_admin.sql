ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0
  CHECK (is_admin IN (0, 1));

CREATE TABLE provider_verifications (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (status IN ('unverified', 'pending', 'verified', 'rejected')),
  legal_name TEXT NOT NULL,
  tax_id TEXT NOT NULL,
  reason TEXT,
  submitted_at INTEGER NOT NULL,
  resolved_at INTEGER
) STRICT;

CREATE INDEX provider_verifications_status_idx
  ON provider_verifications (status, submitted_at DESC);
