-- Migration: reservation_cancelled_status
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Permite el estado `cancelled` en `reservations` (US-026.b). SQLite no permite
-- modificar una restricción CHECK existente, así que se recrea la tabla conservando
-- los datos y los índices.
CREATE TABLE reservations_new (
  id INTEGER PRIMARY KEY,
  experience_id INTEGER NOT NULL REFERENCES experiences (id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled')),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  CHECK ((status = 'pending') = (decided_at IS NULL))
) STRICT;

INSERT INTO reservations_new
  (id, experience_id, client_id, status, price_cents, created_at, decided_at)
SELECT id, experience_id, client_id, status, price_cents, created_at, decided_at
FROM reservations;

DROP TABLE reservations;
ALTER TABLE reservations_new RENAME TO reservations;

CREATE UNIQUE INDEX reservations_one_confirmed
  ON reservations (experience_id) WHERE status = 'confirmed';

CREATE UNIQUE INDEX reservations_one_pending_per_client
  ON reservations (experience_id, client_id) WHERE status = 'pending';

CREATE INDEX reservations_experience_id ON reservations (experience_id);
CREATE INDEX reservations_client_id ON reservations (client_id);
