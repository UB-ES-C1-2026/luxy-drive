-- Allow the admin role on users and add provider verification requests (US-025.b).
PRAGMA foreign_keys = OFF;

CREATE TABLE users_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('client', 'provider', 'admin'))
) STRICT;

INSERT INTO users_new (id, name, email, password_hash, role)
SELECT id, name, email, password_hash, role
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

PRAGMA foreign_keys = ON;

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
