-- Migration: create_reservation_payments
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Pago simulado de una reserva confirmada (US-021.b). Entorno académico: no hay pasarela
-- ni cobros reales, solo métodos de prueba. Fechas en segundos Unix UTC.
--
-- Va en una tabla aparte y sin clave foránea a `reservations` a propósito: otras
-- migraciones rehacen esa tabla (DROP + RENAME, p. ej. US-026.b) copiando solo las
-- columnas que conocen. Una columna nueva en `reservations` se perdería y un
-- ON DELETE CASCADE borraría los pagos al rehacerla. Los ids de reserva se conservan.
CREATE TABLE reservation_payments (
  id INTEGER PRIMARY KEY,
  -- Un solo pago por reserva: lo garantiza la base de datos, no solo la API.
  reservation_id INTEGER NOT NULL UNIQUE,
  reference TEXT NOT NULL UNIQUE,
  method TEXT NOT NULL CHECK (method IN ('test_card', 'test_transfer')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  paid_at INTEGER NOT NULL
) STRICT;
