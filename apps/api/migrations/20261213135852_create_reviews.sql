-- Migration: create_reviews
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Valoraciones de experiencias realizadas (US-022.b). Una por reserva: lo garantiza la base
-- de datos con reservation_id UNIQUE. Fechas en segundos Unix UTC.
--
-- Sin claves foráneas a propósito: otras migraciones rehacen `reservations` y `users`
-- (DROP + RENAME), y en D1 ese DROP borra en cascada las filas que las referencian con
-- ON DELETE CASCADE, aunque se use PRAGMA defer_foreign_keys. Los ids se conservan.
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL UNIQUE,
  experience_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (length(comment) BETWEEN 1 AND 500),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX reviews_experience_id ON reviews (experience_id, created_at);
