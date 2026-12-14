-- Migration: create_notifications
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Avisos de cambio en una reserva, dentro de la cuenta del cliente (US-024.b). Fechas en
-- segundos Unix UTC.
--
-- Sin claves foráneas a propósito: otras migraciones rehacen `reservations` y `users`
-- (DROP + RENAME), y en D1 ese DROP borra en cascada las filas que las referencian con
-- ON DELETE CASCADE, aunque se use PRAGMA defer_foreign_keys. Por eso tampoco va la
-- preferencia como columna de `users`: se perdería al rehacerla.
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  reservation_id INTEGER NOT NULL,
  experience_id INTEGER NOT NULL,
  -- Título en el momento del cambio: el aviso cuenta lo que pasó entonces.
  experience_title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'rejected', 'cancelled')),
  created_at INTEGER NOT NULL,
  -- NULL mientras no está leído.
  read_at INTEGER,
  -- Un aviso por cada estado al que llega una reserva, aunque dos peticiones compitan.
  UNIQUE (reservation_id, status)
) STRICT;

CREATE INDEX notifications_user_id ON notifications (user_id, created_at);

-- Sin fila = avisos activados (valor por defecto de US-024).
CREATE TABLE notification_preferences (
  user_id INTEGER PRIMARY KEY,
  reservation_changes INTEGER NOT NULL CHECK (reservation_changes IN (0, 1))
) STRICT;
