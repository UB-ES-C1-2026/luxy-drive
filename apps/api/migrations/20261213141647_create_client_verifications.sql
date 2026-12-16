-- Migration: create_client_verifications
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Verificación de identidad del cliente (US-031.b). Demo académica: datos identificativos
-- ficticios, sin subir ni guardar documentos reales. Una fila por cliente; sin fila, el
-- cliente está sin verificar. Fechas en segundos Unix UTC.
--
-- Sin clave foránea a `users` a propósito: otras migraciones rehacen esa tabla
-- (DROP + RENAME), y en D1 ese DROP borra en cascada las filas que la referencian con
-- ON DELETE CASCADE, aunque se use PRAGMA foreign_keys = OFF o defer_foreign_keys.
CREATE TABLE client_verifications (
  user_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')),
  full_name TEXT NOT NULL,
  document_number TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  -- Motivo del rechazo; NULL en los demás estados.
  reason TEXT,
  submitted_at INTEGER NOT NULL,
  -- Cuándo la resolvió un administrador; NULL mientras está pendiente.
  resolved_at INTEGER,
  CHECK ((status = 'pending') = (resolved_at IS NULL)),
  CHECK ((status = 'rejected') = (reason IS NOT NULL))
) STRICT;
