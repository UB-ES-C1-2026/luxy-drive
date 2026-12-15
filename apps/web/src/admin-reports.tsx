import {
  Button,
  CircleCheck,
  Dialog,
  EmptyState,
  EyeOff,
  Flag,
  Heading,
  Notice,
  Skeleton,
  SurfaceCard,
  Text,
  TextArea,
} from "@luxydrive/ui";
import type { InferResponseType } from "hono/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { REPORT_REASON_MAX, reportStatusLabel, validateModerationReason } from "./listing-reports";
import { formatReservationDate } from "./reservation";
import { setSessionUser } from "./session";

type Report = InferResponseType<typeof client.api.admin.reports.$get, 200>[number];

type State = { status: "loading" } | { status: "error" } | { status: "ready"; reports: Report[] };
type Feedback = { tone: "info" | "error"; title: string; body?: string };

const saveFailed: Feedback = {
  tone: "error",
  title: "No se ha podido guardar la decisión",
  body: "Comprueba tu conexión e inténtalo de nuevo.",
};

/** Moderación de anuncios denunciados (US-030) en el panel /admin. */
export function AdminReports() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [savingId, setSavingId] = useState<number | null>(null);
  const [hideTarget, setHideTarget] = useState<Report | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const latest = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const request = ++latest.current;
    if (!quiet) setState({ status: "loading" });
    try {
      const res = await client.api.admin.reports.$get({}, { init: { cache: "no-store" } });
      if (request !== latest.current) return;
      const status: number = res.status;
      if (status === 401) return setSessionUser(null);
      if (res.status !== 200) return setState({ status: "error" });
      setState({ status: "ready", reports: await res.json() });
    } catch {
      if (request === latest.current) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (
    report: Report,
    body: { status: "hidden"; reason: string } | { status: "dismissed" },
  ) => {
    setSavingId(report.id);
    setFeedback(null);
    try {
      const res = await client.api.admin.reports[":id"].$patch({
        param: { id: String(report.id) },
        json: body,
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        return false;
      }
      if (res.status === 200) {
        setFeedback({
          tone: "info",
          title: body.status === "hidden" ? "Anuncio ocultado" : "Denuncia descartada",
          body:
            body.status === "hidden"
              ? "Ya no aparece en el catálogo, en las ofertas ni en su detalle público."
              : "El anuncio sigue visible para todos.",
        });
        await load(true);
        return true;
      }
      if (res.status === 400) {
        setReasonError("Indica el motivo de la moderación (hasta 500 caracteres).");
        return false;
      }
      if (res.status === 404 || res.status === 409) {
        setFeedback({
          tone: "info",
          title: "La denuncia ya estaba resuelta",
          body: "Hemos actualizado la lista con el estado actual.",
        });
        await load(true);
        return true;
      }
      setFeedback(saveFailed);
      return false;
    } catch {
      setFeedback(saveFailed);
      return false;
    } finally {
      setSavingId(null);
    }
  };

  const closeHide = () => {
    if (savingId !== null) return;
    setHideTarget(null);
  };

  const submitHide = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hideTarget) return;
    const found = validateModerationReason(reason);
    if (found) return setReasonError(found);
    if (await resolve(hideTarget, { status: "hidden", reason: reason.trim() })) {
      setHideTarget(null);
    }
  };

  return (
    <section aria-labelledby="reports-heading" className="flex min-w-0 flex-col gap-4">
      <Heading as="h2" id="reports-heading" variant="display-sm">
        Anuncios denunciados
      </Heading>

      {feedback && (
        <Notice
          tone={feedback.tone}
          icon={feedback.tone === "info" ? <CircleCheck /> : undefined}
          title={feedback.title}
        >
          {feedback.body}
        </Notice>
      )}

      {state.status === "loading" && (
        <div role="status" aria-label="Cargando anuncios denunciados">
          <Skeleton className="h-24" />
        </div>
      )}

      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar las denuncias"
          action={
            <Button variant="tertiary" size="sm" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          Comprueba tu conexión e inténtalo de nuevo.
        </Notice>
      )}

      {state.status === "ready" && state.reports.length === 0 && (
        <EmptyState
          icon={<Flag aria-hidden />}
          title="No hay denuncias"
          description="Los anuncios que denuncien los usuarios aparecerán aquí."
        />
      )}

      {state.status === "ready" && state.reports.length > 0 && (
        <ul
          aria-label="Anuncios denunciados"
          aria-busy={savingId !== null}
          className="flex flex-col gap-4"
        >
          {state.reports.map((report) => (
            <li key={report.id} className="min-w-0">
              <SurfaceCard className="flex min-w-0 flex-col gap-3">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Heading as="h3" variant="title-md" className="break-words">
                      {report.experienceTitle ?? `Anuncio ${report.experienceId}`}
                    </Heading>
                    <Text variant="caption-sm" tone="muted" className="break-words">
                      {report.reporterName ? `Denunciado por ${report.reporterName} · ` : ""}
                      <time dateTime={report.createdAt}>
                        {formatReservationDate(report.createdAt)}
                      </time>
                    </Text>
                  </div>
                  <Text as="strong" variant="body-sm">
                    {reportStatusLabel[report.status]}
                  </Text>
                </div>
                <Text variant="body-sm" className="break-words">
                  Motivo de la denuncia: {report.reason}
                </Text>
                {report.status === "hidden" && (
                  <Text variant="body-sm" tone="muted" className="break-words">
                    {report.hiddenReason ? `Motivo de moderación: ${report.hiddenReason}` : ""}
                    {report.resolvedAt && (
                      <>
                        {report.hiddenReason ? " · " : ""}Ocultado el{" "}
                        <time dateTime={report.resolvedAt}>
                          {formatReservationDate(report.resolvedAt)}
                        </time>
                      </>
                    )}
                  </Text>
                )}
                {report.status === "dismissed" && report.resolvedAt && (
                  <Text variant="body-sm" tone="muted">
                    Descartada el{" "}
                    <time dateTime={report.resolvedAt}>
                      {formatReservationDate(report.resolvedAt)}
                    </time>
                  </Text>
                )}
                {report.status === "pending" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      icon={<EyeOff aria-hidden className="size-4" />}
                      disabled={savingId !== null}
                      onClick={() => {
                        setHideTarget(report);
                        setReason("");
                        setReasonError(undefined);
                      }}
                    >
                      Ocultar anuncio
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={savingId !== null}
                      onClick={() => void resolve(report, { status: "dismissed" })}
                    >
                      {savingId === report.id && !hideTarget
                        ? "Descartando…"
                        : "Descartar denuncia"}
                    </Button>
                  </div>
                )}
              </SurfaceCard>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={hideTarget !== null} onClose={closeHide} title="Ocultar anuncio">
        {hideTarget && (
          <form noValidate onSubmit={submitHide} className="flex min-w-0 flex-col gap-4">
            <Text className="break-words">
              «{hideTarget.experienceTitle ?? `Anuncio ${hideTarget.experienceId}`}» dejará de
              aparecer en el catálogo, en las ofertas y en su detalle público. El motivo queda
              registrado junto a la decisión.
            </Text>
            <TextArea
              label="Motivo de moderación"
              rows={3}
              placeholder="Por ejemplo, contenido fraudulento confirmado…"
              value={reason}
              maxLength={REPORT_REASON_MAX}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(undefined);
              }}
              error={reasonError}
              required
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="tertiary" onClick={closeHide} disabled={savingId !== null}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingId !== null}>
                {savingId === hideTarget.id ? "Ocultando…" : "Confirmar"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </section>
  );
}
