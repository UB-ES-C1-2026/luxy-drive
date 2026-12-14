-- Migration: add_reservation_cancelled_at
-- Nunca edites una migración ya mergeada: crea una nueva.

ALTER TABLE reservations ADD COLUMN cancelled_at INTEGER
  CHECK (cancelled_at IS NULL OR status = 'rejected');

UPDATE reservations
SET status = 'rejected', cancelled_at = decided_at
WHERE status = 'cancelled';

