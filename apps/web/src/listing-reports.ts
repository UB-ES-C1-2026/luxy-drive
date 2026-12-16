export const REPORT_REASON_MIN = 10;
export const REPORT_REASON_MAX = 500;

/** Las mismas reglas que la API (US-030.b): de 10 a 500 caracteres sin contar los espacios. */
export function validateReportReason(reason: string): string | undefined {
  const trimmed = reason.trim();
  if (!trimmed) return "Escribe por qué denuncias este anuncio.";
  if (trimmed.length < REPORT_REASON_MIN) {
    return `Explica el motivo con al menos ${REPORT_REASON_MIN} caracteres.`;
  }
  if (trimmed.length > REPORT_REASON_MAX) {
    return `El motivo admite hasta ${REPORT_REASON_MAX} caracteres.`;
  }
  return undefined;
}

/** Motivo de moderación del administrador: obligatorio al ocultar, hasta 500 caracteres. */
export function validateModerationReason(reason: string): string | undefined {
  const trimmed = reason.trim();
  if (!trimmed) return "Indica el motivo de la moderación.";
  if (trimmed.length > REPORT_REASON_MAX) {
    return `El motivo admite hasta ${REPORT_REASON_MAX} caracteres.`;
  }
  return undefined;
}

export const reportStatusLabel = {
  pending: "Pendiente de revisión",
  hidden: "Anuncio ocultado",
  dismissed: "Denuncia descartada",
} as const;
