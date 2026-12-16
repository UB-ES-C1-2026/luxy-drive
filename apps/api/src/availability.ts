// "Available" as defined in US-001 (published, active offer, future service) plus SP-003
// and US-028: private listings must have no confirmed reservation, while shared listings
// remain available while confirmed seats stay strictly below capacity. Since US-030, an
// admin has not hidden it either. Bind the current Unix time twice, in this order.
export const AVAILABLE = `(experiences.published = 1 AND experiences.offer_active = 1
  AND experiences.offer_expires_at > ? AND experiences.service_at > ?
  AND experiences.hidden_at IS NULL
  AND (
    (experiences.booking_mode = 'private' AND NOT EXISTS (
      SELECT 1 FROM reservations
      WHERE reservations.experience_id = experiences.id AND reservations.status = 'confirmed'
    ))
    OR
    (experiences.booking_mode = 'shared' AND COALESCE((
      SELECT SUM(reservations.seats) FROM reservations
      WHERE reservations.experience_id = experiences.id AND reservations.status = 'confirmed'
    ), 0) < experiences.capacity)
  ))`;

export const AVAILABLE_SEATS_SQL = `CASE
  WHEN experiences.booking_mode = 'shared' THEN MAX(0, experiences.capacity - COALESCE((
    SELECT SUM(reservations.seats) FROM reservations
    WHERE reservations.experience_id = experiences.id AND reservations.status = 'confirmed'
  ), 0))
  WHEN EXISTS (
    SELECT 1 FROM reservations
    WHERE reservations.experience_id = experiences.id AND reservations.status = 'confirmed'
  ) THEN 0
  ELSE experiences.capacity
END`;

// Per-seat price rounded up to the nearest cent (US-028).
export function seatPriceCents(priceCents: number, capacity: number) {
  return Math.ceil(priceCents / capacity);
}
