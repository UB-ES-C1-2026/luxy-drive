import {
  Button,
  CircleCheck,
  Divider,
  EmptyState,
  formatPriceCents,
  Heading,
  Notice,
  Skeleton,
  Text,
  Users,
} from "@luxydrive/ui";
import { useRouter } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { formatReservationDate } from "./reservation";
import { participantsLabel } from "./reservation-group";
import { setSessionUser } from "./session";

type ReceivedInvitation = InferResponseType<typeof client.api.invitations.$get, 200>[number];

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; invitations: ReceivedInvitation[] };

export function ReceivedInvitations() {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [joinedTitle, setJoinedTitle] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setState({ status: "loading" });
    setAcceptError(null);
    try {
      const res = await client.api.invitations.$get({}, { init: { signal, cache: "no-store" } });
      if (signal.aborted) return;
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (!res.ok) throw new Error("invitations_unavailable");
      const rows = await res.json();
      if (!signal.aborted) setState({ status: "ready", invitations: rows });
    } catch {
      if (!signal.aborted) setState({ status: "error" });
    }
  }, [router]);

  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, [refresh]);

  const accept = async (invitation: ReceivedInvitation) => {
    setAcceptError(null);
    setJoinedTitle(null);
    setAcceptingId(invitation.id);
    try {
      const res = await client.api.invitations[":id"].accept.$post({
        param: { id: String(invitation.id) },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (res.status === 200) {
        const updated = await res.json();
        setState((current) =>
          current.status === "ready"
            ? {
                status: "ready",
                invitations: current.invitations.map((item) =>
                  item.id === updated.id
                    ? {
                        ...item,
                        status: updated.status,
                        participants: updated.participants,
                        pricePerPerson: updated.pricePerPerson,
                      }
                    : item,
                ),
              }
            : current,
        );
        setJoinedTitle(invitation.experienceTitle);
        return;
      }
      if (res.status === 409) {
        const body: unknown = await res.json().catch(() => null);
        await refresh();
        if (
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          body.error === "invalid_reservation_status"
        ) {
          setAcceptError("Esta reserva ya no está activa, así que no puedes unirte al grupo.");
        }
        return;
      }
      setAcceptError("Comprueba tu conexión e inténtalo de nuevo.");
    } catch {
      setAcceptError("Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <section
      aria-labelledby="received-invitations"
      aria-busy={state.status === "loading"}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading as="h2" id="received-invitations" variant="display-sm">
          Invitaciones recibidas
        </Heading>
        {state.status === "ready" && (
          <Button variant="tertiary" size="sm" onClick={refresh}>
            Actualizar
          </Button>
        )}
      </div>

      {joinedTitle && (
        <Notice icon={<CircleCheck />} title="Te has unido al grupo">
          Ya formas parte del grupo privado de «{joinedTitle}».
        </Notice>
      )}

      {acceptError && (
        <Notice tone="error" title="No se ha podido aceptar la invitación">
          {acceptError}
        </Notice>
      )}

      {state.status === "loading" && (
        <div role="status" aria-label="Cargando invitaciones recibidas">
          <Skeleton className="h-16" />
        </div>
      )}

      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar tus invitaciones"
          action={
            <Button variant="tertiary" size="sm" onClick={refresh}>
              Reintentar
            </Button>
          }
        />
      )}

      {state.status === "ready" &&
        (state.invitations.length === 0 ? (
          <EmptyState
            icon={<Users aria-hidden />}
            title="No tienes invitaciones recibidas"
            description="Cuando alguien te invite a compartir una reserva privada la verás aquí."
          />
        ) : (
          <ul aria-label="Invitaciones recibidas" className="flex flex-col gap-5">
            {state.invitations.map((invitation, index) => (
              <li key={invitation.id} className="flex min-w-0 flex-col gap-2">
                {index > 0 && <Divider tone="soft" />}
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 max-w-full flex-col gap-1">
                    <Heading as="h3" variant="title-md" className="break-words">
                      {invitation.experienceTitle}
                    </Heading>
                    <Text variant="body-sm" tone="muted">
                      <time dateTime={invitation.serviceAt}>
                        {formatReservationDate(invitation.serviceAt)}
                      </time>
                    </Text>
                  </div>
                  <Text as="strong" variant="body-sm">
                    {invitation.status === "accepted" ? "Te has unido" : "Pendiente"}
                  </Text>
                </div>
                <Text variant="body-sm">
                  {invitation.status === "accepted" ? (
                    <>
                      <strong>{participantsLabel(invitation.participants)}</strong> ·{" "}
                      <strong>{formatPriceCents(invitation.pricePerPerson)}</strong> por persona
                    </>
                  ) : (
                    <>
                      {participantsLabel(invitation.participants)}{" "}
                      {invitation.participants === 1 ? "confirmado" : "confirmados"} · Tu parte al
                      unirte: <strong>{formatPriceCents(invitation.pricePerPerson)}</strong> por
                      persona
                    </>
                  )}
                </Text>
                {invitation.status === "pending" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={acceptingId !== null}
                      onClick={() => void accept(invitation)}
                    >
                      {acceptingId === invitation.id ? "Uniéndome…" : "Unirme al grupo"}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
