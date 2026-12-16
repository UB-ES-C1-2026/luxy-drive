export const reservationStatusLabel = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  rejected: "Rechazada",
  cancelled: "Anulada",
};

export type ReservationStatus = keyof typeof reservationStatusLabel;

/** Valoración del cliente (US-022); `null` mientras no la ha valorado. */
export type ReservationReview = { rating: number; comment: string; createdAt: string };
/** Comprobante del pago simulado (US-021); `null` mientras no está pagada. */
export type ReservationPayment = { reference: string; method: string; paidAt: string };

export type ReservationSummary = {
  id: number;
  experienceTitle: string;
  serviceAt: string;
  seats?: number;
  status: ReservationStatus;
  /** Importe de la reserva en euros. */
  price: number;
  payment: ReservationPayment | null;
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

function isPayment(value: unknown): value is ReservationPayment | null {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  return (
    "reference" in value &&
    typeof value.reference === "string" &&
    "method" in value &&
    typeof value.method === "string" &&
    "paidAt" in value &&
    typeof value.paidAt === "string" &&
    Number.isFinite(Date.parse(value.paidAt))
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
    (value.status === "pending" ||
      value.status === "confirmed" ||
      value.status === "rejected" ||
      value.status === "cancelled") &&
    "price" in value &&
    typeof value.price === "number" &&
    Number.isFinite(value.price) &&
    "payment" in value &&
    isPayment(value.payment) &&
    "review" in value &&
    isReview(value.review)
  );
}

const CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canCancelReservation(
  reservation: Pick<ReservationSummary, "status" | "serviceAt">,
  nowMs = Date.now(),
) {
  if (reservation.status === "pending") return true;
  if (reservation.status === "confirmed") {
    return Date.parse(reservation.serviceAt) - nowMs >= CANCELLATION_WINDOW_MS;
  }
  return false;
}

export function isCancellationWindowClosed(
  reservation: Pick<ReservationSummary, "status" | "serviceAt">,
  nowMs = Date.now(),
) {
  return (
    reservation.status === "confirmed" &&
    Date.parse(reservation.serviceAt) - nowMs < CANCELLATION_WINDOW_MS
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
