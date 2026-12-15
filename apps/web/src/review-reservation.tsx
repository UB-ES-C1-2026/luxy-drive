import { Button, Dialog, Notice, StarRatingInput, Text, TextArea } from "@luxydrive/ui";
import { type FormEvent, useState } from "react";
import { client } from "./api";
import type { ReservationSummary } from "./reservation";

export const MAX_COMMENT = 500;

type Errors = { rating?: string; comment?: string };
type Problem = { title: string; body: string };

const sendFailed: Problem = {
  title: "No se ha podido enviar la valoración",
  body: "Comprueba tu conexión e inténtalo de nuevo.",
};

// Motivos por los que la API no deja valorar la reserva (409).
const refused: Record<string, Problem> = {
  already_reviewed: {
    title: "Ya has valorado esta reserva",
    body: "Cada reserva se valora una sola vez. Al cerrar esta ventana la verás como valorada.",
  },
  service_not_finished: {
    title: "Todavía no se puede valorar",
    body: "Podrás valorar la experiencia cuando haya pasado la fecha del servicio.",
  },
  invalid_reservation_status: {
    title: "Esta reserva no se puede valorar",
    body: "Solo se valoran las reservas confirmadas que ya se han realizado.",
  },
};

/** Comprueba la valoración antes de enviarla, con los mismos límites que la API. */
export function validateReview(rating: number, comment: string): Errors {
  const errors: Errors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.rating = "Elige de 1 a 5 estrellas.";
  }
  const length = comment.trim().length;
  if (length === 0) errors.comment = "Escribe un comentario sobre la experiencia.";
  else if (length > MAX_COMMENT) {
    errors.comment = `Escribe un comentario de ${MAX_COMMENT} caracteres como máximo.`;
  }
  return errors;
}

/**
 * "Valorar experiencia" de una reserva ya realizada (US-022): estrellas y comentario en un
 * diálogo. `onDone` recarga la lista para que la reserva se vea valorada.
 */
export function ReviewReservation({
  reservation,
  onDone,
}: {
  reservation: ReservationSummary;
  onDone: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const close = () => {
    if (sending) return;
    setOpen(false);
    setErrors({});
    // Si ya estaba valorada, la lista lo enseña al cerrar.
    if (problem && problem !== sendFailed) void onDone();
    setProblem(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const found = validateReview(rating, comment);
    setErrors(found);
    if (found.rating || found.comment) return;

    setSending(true);
    try {
      const res = await client.api.reviews.$post({
        json: { reservationId: reservation.id, rating, comment: comment.trim() },
      });
      const status: number = res.status;
      if (res.ok || status === 401) {
        setOpen(false);
        return await onDone();
      }
      const body: unknown = await res.json().catch(() => null);
      const code =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : "";
      if (code === "invalid_rating") return setErrors({ rating: "Elige de 1 a 5 estrellas." });
      if (code === "invalid_comment") {
        return setErrors({
          comment: `Escribe un comentario de 1 a ${MAX_COMMENT} caracteres.`,
        });
      }
      setProblem(refused[code] ?? sendFailed);
    } catch {
      setProblem(sendFailed);
    } finally {
      setSending(false);
    }
  };

  const formId = `review-${reservation.id}`;

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Valorar experiencia
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Valorar experiencia"
        footer={
          <>
            <Button variant="tertiary" onClick={close} disabled={sending}>
              Cancelar
            </Button>
            <Button type="submit" form={formId} disabled={sending}>
              {sending ? "Enviando valoración…" : "Enviar valoración"}
            </Button>
          </>
        }
      >
        <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-5">
          <Text className="break-words">{reservation.experienceTitle}</Text>
          <StarRatingInput
            label="Puntuación"
            value={rating}
            onChange={(value) => {
              setRating(value);
              setErrors((current) => ({ ...current, rating: undefined }));
            }}
            error={errors.rating}
            disabled={sending}
          />
          <TextArea
            label="Comentario"
            value={comment}
            onChange={(event) => {
              setComment(event.target.value);
              setErrors((current) => ({ ...current, comment: undefined }));
            }}
            maxLength={MAX_COMMENT}
            error={errors.comment}
            hint={`${comment.length} de ${MAX_COMMENT} caracteres`}
            disabled={sending}
          />
          {problem && (
            <Notice tone="error" title={problem.title}>
              {problem.body}
            </Notice>
          )}
        </form>
      </Dialog>
    </>
  );
}
