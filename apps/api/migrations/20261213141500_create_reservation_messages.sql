CREATE TABLE reservation_messages (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) >= 1 AND length(body) <= 1000),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX reservation_messages_reservation_idx
  ON reservation_messages (reservation_id, created_at, id);
