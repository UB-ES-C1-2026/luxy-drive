ALTER TABLE reservations ADD COLUMN cancelled_at INTEGER
  CHECK (cancelled_at IS NULL OR status = 'rejected');
