import {
  BadgeCheck,
  Button,
  CircleCheck,
  Dialog,
  EmptyState,
  Heading,
  Notice,
  ShieldCheck,
  Skeleton,
  SurfaceCard,
  Text,
  TextArea,
} from "@luxydrive/ui";
import type { InferResponseType } from "hono/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { formatBirthDate, identityStatusLabel } from "./client-verification";
import { formatReservationDate } from "./reservation";
import { setSessionUser } from "./session";

type Item = InferResponseType<typeof client.api.admin.verifications.clients.$get, 200>[number];

type State = { status: "loading" } | { status: "error" } | { status: "ready"; items: Item[] };
type Feedback = { tone: "info" | "error"; title: string; body?: string };

const saveFailed: Feedback = {
  tone: "error",
  title: "No se ha podido guardar la resolución",
  body: "Comprueba tu conexión e inténtalo de nuevo.",
};

/** Cola de verificaciones de identidad de clientes (US-031) en el panel /admin. */
export function AdminClientVerifications() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [savingId, setSavingId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Item | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const latest = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const request = ++latest.current;
    if (!quiet) setState({ status: "loading" });
    try {
      const res = await client.api.admin.verifications.clients.$get(
        {},
        { init: { cache: "no-store" } },
      );
      if (request !== latest.current) return;
      const status: number = res.status;
      if (status === 401) return setSessionUser(null);
      if (res.status !== 200) return setState({ status: "error" });
      setState({ status: "ready", items: await res.json() });
    } catch {
      if (request === latest.current) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (
    item: Item,
    body: { status: "verified" } | { status: "rejected"; reason: string },
  ) => {
    setSavingId(item.id);
    setFeedback(null);
    try {
      const res = await client.api.admin.verifications.clients[":id"].$patch({
        param: { id: String(item.id) },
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
          title: body.status === "verified" ? "Identidad verificada" : "Verificación rechazada",
          body:
            body.status === "verified"
              ? "Los proveedores ya ven al cliente como verificado en sus solicitudes."
              : "El cliente verá el motivo en su cuenta y podrá reenviarla.",
        });
        await load(true);
        return true;
      }
      if (res.status === 400) {
        setReasonError("Escribe el motivo del rechazo (hasta 500 caracteres).");
        return false;
      }
      if (res.status === 404 || res.status === 409) {
        setFeedback({
          tone: "info",
          title: "La solicitud ya estaba resuelta",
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

  const closeReject = () => {
    if (savingId !== null) return;
    setRejectTarget(null);
  };

  const submitReject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rejectTarget) return;
    const trimmed = reason.trim();
    if (!trimmed) return setReasonError("Escribe el motivo del rechazo.");
    if (trimmed.length > 500) return setReasonError("El motivo admite hasta 500 caracteres.");
    if (await resolve(rejectTarget, { status: "rejected", reason: trimmed })) {
      setRejectTarget(null);
    }
  };

  return (
    <section aria-labelledby="client-verifications-heading" className="flex min-w-0 flex-col gap-4">
      <Heading as="h2" id="client-verifications-heading" variant="display-sm">
        Verificaciones de clientes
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
        <div role="status" aria-label="Cargando verificaciones de clientes">
          <Skeleton className="h-24" />
        </div>
      )}

      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar las verificaciones de clientes"
          action={
            <Button variant="tertiary" size="sm" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          Comprueba tu conexión e inténtalo de nuevo.
        </Notice>
      )}

      {state.status === "ready" && state.items.length === 0 && (
        <EmptyState
          icon={<ShieldCheck aria-hidden />}
          title="No hay solicitudes de clientes"
          description="Las verificaciones de identidad que envíen los clientes aparecerán aquí."
        />
      )}

      {state.status === "ready" && state.items.length > 0 && (
        <ul
          aria-label="Verificaciones de clientes"
          aria-busy={savingId !== null}
          className="flex flex-col gap-4"
        >
          {state.items.map((item) => (
            <li key={item.id} className="min-w-0">
              <SurfaceCard className="flex min-w-0 flex-col gap-3">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Heading as="h3" variant="title-md" className="break-words">
                      {item.fullName}
                    </Heading>
                    <Text variant="body-sm" tone="muted" className="break-words">
                      Documento: {item.documentNumber} · Nacimiento:{" "}
                      {formatBirthDate(item.birthDate)}
                    </Text>
                    <Text variant="caption-sm" tone="muted" className="break-words">
                      {item.name ? `Cuenta: ${item.name} · ` : ""}Enviada el{" "}
                      <time dateTime={item.submittedAt}>
                        {formatReservationDate(item.submittedAt)}
                      </time>
                    </Text>
                  </div>
                  <Text as="strong" variant="body-sm">
                    {identityStatusLabel[item.status]}
                  </Text>
                </div>
                {item.status === "rejected" && item.reason && (
                  <Text variant="body-sm" tone="muted" className="break-words">
                    Motivo: {item.reason}
                  </Text>
                )}
                {item.status === "pending" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      icon={<BadgeCheck aria-hidden className="size-4" />}
                      disabled={savingId !== null}
                      onClick={() => void resolve(item, { status: "verified" })}
                    >
                      {savingId === item.id && !rejectTarget ? "Aprobando…" : "Aprobar"}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={savingId !== null}
                      onClick={() => {
                        setRejectTarget(item);
                        setReason("");
                        setReasonError(undefined);
                      }}
                    >
                      Rechazar
                    </Button>
                  </div>
                )}
              </SurfaceCard>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={rejectTarget !== null}
        onClose={closeReject}
        title="Rechazar verificación de identidad"
      >
        {rejectTarget && (
          <form noValidate onSubmit={submitReject} className="flex min-w-0 flex-col gap-4">
            <Text className="break-words">
              Indica por qué se rechaza la verificación de «{rejectTarget.fullName}». El cliente
              verá este motivo en su cuenta.
            </Text>
            <TextArea
              label="Motivo del rechazo"
              rows={3}
              placeholder="Explica qué datos deben corregirse…"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(undefined);
              }}
              error={reasonError}
              required
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="tertiary" onClick={closeReject} disabled={savingId !== null}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingId !== null}>
                {savingId === rejectTarget.id ? "Rechazando…" : "Confirmar rechazo"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </section>
  );
}
