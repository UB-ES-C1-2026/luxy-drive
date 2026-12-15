import { Button, CircleCheck, Dialog, Flag, Notice, Text, TextArea } from "@luxydrive/ui";
import { type FormEvent, useState } from "react";
import { client } from "./api";
import { REPORT_REASON_MAX, validateReportReason } from "./listing-reports";
import { setSessionUser, useSessionUser } from "./session";

type Sent = "sent" | "already_reported";

/** «Denunciar anuncio» en el detalle de una experiencia (US-030), solo con sesión. */
export function ReportListing({ experienceId }: { experienceId: number }) {
  const user = useSessionUser();
  if (!user) return null;
  return <ReportForm key={`${user.id}-${experienceId}`} experienceId={experienceId} />;
}

function ReportForm({ experienceId }: { experienceId: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);

  const close = () => {
    if (sending) return;
    setOpen(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const found = validateReportReason(reason);
    if (found) {
      setError(found);
      return;
    }
    setSending(true);
    try {
      const res = await client.api.experiences[":id"].report.$post({
        param: { id: String(experienceId) },
        json: { reason: reason.trim() },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        return;
      }
      if (res.status === 201 || res.status === 409) {
        setSent(res.status === 201 ? "sent" : "already_reported");
        setOpen(false);
        setReason("");
        return;
      }
      if (res.status === 400) {
        setError(`Explica el motivo con 10 a ${REPORT_REASON_MAX} caracteres.`);
        return;
      }
      if (res.status === 404) {
        setSubmitError("Este anuncio ya no está disponible.");
        return;
      }
      setSubmitError("Comprueba tu conexión e inténtalo de nuevo.");
    } catch {
      setSubmitError("Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <Notice
        icon={<CircleCheck />}
        title={sent === "sent" ? "Denuncia enviada" : "Ya has denunciado este anuncio"}
      >
        Un administrador la revisará. Mientras tanto, el anuncio sigue visible.
      </Notice>
    );
  }

  return (
    <>
      <Button
        variant="tertiary"
        size="sm"
        icon={<Flag aria-hidden className="size-4" />}
        className="self-start"
        onClick={() => {
          setError(undefined);
          setSubmitError(null);
          setOpen(true);
        }}
      >
        Denunciar anuncio
      </Button>
      <Dialog open={open} onClose={close} title="Denunciar anuncio">
        <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
          <Text className="break-words">
            Cuéntanos qué ocurre con este anuncio. Un administrador lo revisará; el anuncio no se
            oculta solo por denunciarlo.
          </Text>
          {submitError && (
            <Notice tone="error" title="No se ha podido enviar la denuncia">
              {submitError}
            </Notice>
          )}
          <TextArea
            label="Motivo de la denuncia"
            rows={4}
            placeholder="Por ejemplo, las fotos no corresponden al vehículo anunciado…"
            value={reason}
            maxLength={REPORT_REASON_MAX}
            hint={`${reason.trim().length} de ${REPORT_REASON_MAX} caracteres (mínimo 10).`}
            onChange={(event) => {
              setReason(event.target.value);
              setError(undefined);
            }}
            error={error}
            required
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="tertiary" onClick={close} disabled={sending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={sending}>
              {sending ? "Enviando…" : "Enviar denuncia"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
