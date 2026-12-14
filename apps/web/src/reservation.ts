export const reservationStatusLabel = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  rejected: "Rechazada",
};

export type ReservationStatus = keyof typeof reservationStatusLabel;

/** Comprobante del pago simulado (US-021); `null` mientras no está pagada. */
export type ReservationPayment = { reference: string; method: string; paidAt: string };

export type ReservationSummary = {
  id: number;
  experienceTitle: string;
  serviceAt: string;
  status: ReservationStatus;
  /** Importe de la reserva en euros. */
  price: number;
  payment: ReservationPayment | null;
};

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
    (value.status === "pending" || value.status === "confirmed" || value.status === "rejected") &&
    "price" in value &&
    typeof value.price === "number" &&
    Number.isFinite(value.price) &&
    "payment" in value &&
    isPayment(value.payment)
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
