-- Migration: create_reports
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Denuncias de anuncios y moderación (US-030.b). Fechas en segundos Unix UTC.
--
-- Un anuncio ocultado por un administrador deja de estar disponible (catálogo, ofertas,
-- detalle y solicitudes). hidden_reason guarda el motivo, que es obligatorio.
-- NULL = no ocultado.
ALTER TABLE experiences ADD COLUMN hidden_at INTEGER;
ALTER TABLE experiences ADD COLUMN hidden_reason TEXT
  CHECK (hidden_reason IS NULL OR length(hidden_reason) BETWEEN 1 AND 500);

-- Sin claves foráneas a propósito: otras migraciones rehacen `users` (DROP + RENAME), y en
-- D1 ese DROP borra en cascada las filas que la referencian con ON DELETE CASCADE, aunque
-- se use PRAGMA foreign_keys = OFF o defer_foreign_keys.
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  experience_id INTEGER NOT NULL,
  reporter_id INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  -- pending: sin revisar; hidden: el administrador ocultó el anuncio; dismissed: descartada.
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'hidden', 'dismissed')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  CHECK ((status = 'pending') = (resolved_at IS NULL))
) STRICT;

-- Una sola denuncia pendiente por persona y anuncio, aunque dos peticiones compitan.
CREATE UNIQUE INDEX reports_one_pending
  ON reports (experience_id, reporter_id) WHERE status = 'pending';

CREATE INDEX reports_status ON reports (status, created_at);
