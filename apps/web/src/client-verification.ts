export type IdentityValues = { fullName: string; documentNumber: string; birthDate: string };
export type IdentityField = keyof IdentityValues;
export type IdentityErrors = Partial<Record<IdentityField, string>>;

export const identityStatusLabel = {
  unverified: "Sin verificar",
  pending: "Pendiente de revisión",
  verified: "Verificada",
  rejected: "Rechazada",
} as const;

const DOCUMENT = /^[A-Z0-9-]{5,20}$/;

export const identityMessages = {
  fullNameEmpty: "Escribe tu nombre completo.",
  fullNameLength: "El nombre completo debe tener entre 3 y 120 caracteres.",
  documentEmpty: "Escribe tu número de documento.",
  documentInvalid: "Escribe un número de documento de 5 a 20 letras, números o guiones.",
  birthDateEmpty: "Indica tu fecha de nacimiento.",
  birthDateInvalid: "Indica una fecha de nacimiento válida y anterior a hoy.",
} as const;

/** `YYYY-MM-DD` de hoy en hora local, para el `max` del campo de fecha. */
export function todayIso(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function isPastDate(value: string, now: Date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // Descarta días imposibles como el 30 de febrero en vez de pasarlos al mes siguiente.
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value)) return false;
  return value >= "1900-01-01" && date.getTime() < now.getTime();
}

/** Las mismas reglas que la API (US-031.b), para avisar en el campo antes de enviar. */
export function validateIdentity(values: IdentityValues, now = new Date()): IdentityErrors {
  const errors: IdentityErrors = {};
  const fullName = values.fullName.trim();
  const documentNumber = values.documentNumber.trim().toUpperCase();
  if (!fullName) errors.fullName = identityMessages.fullNameEmpty;
  else if (fullName.length < 3 || fullName.length > 120) {
    errors.fullName = identityMessages.fullNameLength;
  }
  if (!documentNumber) errors.documentNumber = identityMessages.documentEmpty;
  else if (!DOCUMENT.test(documentNumber)) errors.documentNumber = identityMessages.documentInvalid;
  if (!values.birthDate) errors.birthDate = identityMessages.birthDateEmpty;
  else if (!isPastDate(values.birthDate, now)) errors.birthDate = identityMessages.birthDateInvalid;
  return errors;
}

/** Traduce el `400` de la API al campo que lo ha causado. */
export function identityErrorFromApi(code: string): IdentityErrors | null {
  if (code === "invalid_full_name") return { fullName: identityMessages.fullNameLength };
  if (code === "invalid_document_number") {
    return { documentNumber: identityMessages.documentInvalid };
  }
  if (code === "invalid_birth_date") return { birthDate: identityMessages.birthDateInvalid };
  return null;
}

/** Fecha de nacimiento `YYYY-MM-DD` como "12 mar 1990", sin desfase de zona horaria. */
export function formatBirthDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
