-- Migration: shared_experiences
-- Nunca edites una migración ya mergeada: crea una nueva.

-- Experiencias compartidas por plazas (US-028.b). Por defecto toda experiencia
-- sigue siendo privada completa y toda reserva solicita 1 plaza.
ALTER TABLE experiences ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'private'
  CHECK (booking_mode IN ('private', 'shared'));

ALTER TABLE reservations ADD COLUMN seats INTEGER NOT NULL DEFAULT 1
  CHECK (seats > 0);

-- Las experiencias compartidas pueden tener varias reservas confirmadas mientras
-- la suma de sus plazas no supere la capacidad del anuncio.
DROP INDEX IF EXISTS reservations_one_confirmed;

CREATE TRIGGER reservations_enforce_capacity_insert
BEFORE INSERT ON reservations
WHEN NEW.status = 'confirmed'
BEGIN
  SELECT CASE
    WHEN (SELECT booking_mode FROM experiences WHERE id = NEW.experience_id) = 'private'
      AND EXISTS (
        SELECT 1 FROM reservations
        WHERE experience_id = NEW.experience_id AND status = 'confirmed'
      )
    THEN RAISE(ABORT, 'UNIQUE constraint failed: reservations.private_confirmed')
    WHEN (SELECT booking_mode FROM experiences WHERE id = NEW.experience_id) = 'shared'
      AND COALESCE((
        SELECT SUM(seats) FROM reservations
        WHERE experience_id = NEW.experience_id AND status = 'confirmed'
      ), 0) + NEW.seats > (SELECT capacity FROM experiences WHERE id = NEW.experience_id)
    THEN RAISE(ABORT, 'CHECK constraint failed: reservations.seats_capacity')
  END;
END;

CREATE TRIGGER reservations_enforce_capacity_update
BEFORE UPDATE OF status, seats ON reservations
WHEN NEW.status = 'confirmed'
BEGIN
  SELECT CASE
    WHEN (SELECT booking_mode FROM experiences WHERE id = NEW.experience_id) = 'private'
      AND EXISTS (
        SELECT 1 FROM reservations
        WHERE experience_id = NEW.experience_id AND status = 'confirmed' AND id <> NEW.id
      )
    THEN RAISE(ABORT, 'UNIQUE constraint failed: reservations.private_confirmed')
    WHEN (SELECT booking_mode FROM experiences WHERE id = NEW.experience_id) = 'shared'
      AND COALESCE((
        SELECT SUM(seats) FROM reservations
        WHERE experience_id = NEW.experience_id AND status = 'confirmed' AND id <> NEW.id
      ), 0) + NEW.seats > (SELECT capacity FROM experiences WHERE id = NEW.experience_id)
    THEN RAISE(ABORT, 'CHECK constraint failed: reservations.seats_capacity')
  END;
END;
