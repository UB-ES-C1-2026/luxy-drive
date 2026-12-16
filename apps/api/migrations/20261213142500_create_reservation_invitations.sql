CREATE TABLE reservation_invitations (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations (id) ON DELETE CASCADE,
  invitee_email TEXT NOT NULL,
  invitee_user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at INTEGER NOT NULL
) STRICT;

CREATE UNIQUE INDEX reservation_invitations_unique_email
  ON reservation_invitations (reservation_id, invitee_email);

CREATE INDEX reservation_invitations_reservation_idx
  ON reservation_invitations (reservation_id);

CREATE INDEX reservation_invitations_email_idx
  ON reservation_invitations (invitee_email);
