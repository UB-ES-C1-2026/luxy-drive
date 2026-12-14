-- Migration: provider_verification_and_admin
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Sustituye a 20261213142000_provider_verification_and_admin.sql, que se reescribió
-- dentro de la PR y dev pudo aplicar en otra versión (TR-013).
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0
  CHECK (is_admin IN (0, 1));

CREATE TABLE IF NOT EXISTS provider_verifications (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (status IN ('unverified', 'pending', 'verified', 'rejected')),
  legal_name TEXT NOT NULL,
  tax_id TEXT NOT NULL,
  reason TEXT,
  submitted_at INTEGER NOT NULL,
  resolved_at INTEGER
) STRICT;

CREATE INDEX IF NOT EXISTS provider_verifications_status_idx
  ON provider_verifications (status, submitted_at DESC);
