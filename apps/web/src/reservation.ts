export const reservationStatusLabel = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  rejected: "Rechazada",
};

export type ReservationStatus = keyof typeof reservationStatusLabel;

/** Valoración del cliente (US-022); `null` mientras no la ha valorado. */
export type ReservationReview = { rating: number; comment: string; createdAt: string };

export type ReservationSummary = {
  id: number;
  experienceTitle: string;
  serviceAt: string;
  status: ReservationStatus;
  review: ReservationReview | null;
};

function isReview(value: unknown): value is ReservationReview | null {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  return (
    "rating" in value &&
    typeof value.rating === "number" &&
    "comment" in value &&
    typeof value.comment === "string" &&
    "createdAt" in value &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt))
  );
}

/** Se puede valorar una reserva confirmada cuyo servicio ya ha pasado, una sola vez. */
export function canReview(reservation: ReservationSummary, now = Date.now()) {
  return (
    reservation.status === "confirmed" &&
    reservation.review === null &&
    Date.parse(reservation.serviceAt) <= now
  );
}

export function isReservationSummary(value: unknown): value is ReservationSummary {
  if (!value || typeof value !== "object") return false;
  return (
    "id" in value &&
    typeof value.id === "number" &&
    Number.isSafeInteger(value.id) &&
    value.id > 0 &&
    "experienceTitle" in value &&
    typeof value.experienceTitle === "string" &&
    "serviceAt" in value &&
    typeof value.serviceAt === "string" &&
    Number.isFinite(Date.parse(value.serviceAt)) &&
    "status" in value &&
    (value.status === "pending" || value.status === "confirmed" || value.status === "rejected") &&
    "review" in value &&
    isReview(value.review)
  );
}

const serviceDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatReservationDate(iso: string) {
  return serviceDate.format(new Date(iso));
}
