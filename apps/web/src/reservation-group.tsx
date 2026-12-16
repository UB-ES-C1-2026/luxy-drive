import {
  Button,
  CircleCheck,
  formatPriceCents,
  Notice,
  Skeleton,
  Text,
  TextInput,
} from "@luxydrive/ui";
import { useRouter } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { setSessionUser } from "./session";

export type ReservationGroupData = InferResponseType<
  (typeof client.api.reservations)[":id"]["group"]["$get"],
  200
>;

export function participantsLabel(count: number): string {
  return count === 1 ? "1 participante" : `${count} participantes`;
}

export function remainingSlotsLabel(count: number): string {
  if (count <= 0) return "Sin plazas libres para invitar";
  return count === 1 ? "1 plaza libre para invitar" : `${count} plazas libres para invitar`;
}

/** La parte de quien organiza cuando el total no se reparte exacto a céntimos, o `null`. */
export function organizerShareLabel(pricePerPerson: number, organizerPrice: number): string | null {
  if (organizerPrice === pricePerPerson) return null;
  return `Tu parte: ${formatPriceCents(organizerPrice)}, para que la suma sea exactamente el total.`;
}

export function inviteErrorMessage(code: string): string {
  switch (code) {
    case "capacity_exceeded":
      return "No quedan plazas en tu grupo.";
    case "already_invited":
      return "Ya has invitado a esta persona.";
    case "invalid_email":
      return "Escribe un correo válido, por ejemplo nombre@dominio.com.";
    case "invalid_reservation_status":
      return "Solo puedes invitar a acompañantes en reservas pendientes o confirmadas.";
    default:
      return "No se ha podido enviar la invitación. Inténtalo de nuevo.";
  }
}

const invitationStatusLabel = {
  pending: "Pendiente",
  accepted: "Aceptada",
} as const;

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; group: ReservationGroupData };

export function ReservationGroup({ reservationId }: { reservationId: number }) {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string>();
  const [sendError, setSendError] = useState<string | null>(null);
  const [invitedEmail, setInvitedEmail] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    try {
      const res = await client.api.reservations[":id"].group.$get(
        { param: { id: String(reservationId) } },
        { init: { signal, cache: "no-store" } },
      );
      if (signal.aborted) return;
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (!res.ok) throw new Error("group_unavailable");
      const group = await res.json();
      if (!signal.aborted) setState({ status: "ready", group });
    } catch {
      if (!signal.aborted) setState({ status: "error" });
    }
  }, [reservationId, router]);

  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, [load]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSendError(null);
    setInvitedEmail(null);
    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError("Escribe el correo del acompañante.");
      return;
    }
    if (!trimmed.includes("@")) {
      setEmailError("Escribe un correo válido, por ejemplo nombre@dominio.com.");
      return;
    }

    setEmailError(undefined);
    setSending(true);
    try {
      const res = await client.api.reservations[":id"].invitations.$post({
        param: { id: String(reservationId) },
        json: { email: trimmed },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (res.status === 201) {
        setEmail("");
        setInvitedEmail(trimmed.toLowerCase());
        await load();
        return;
      }
      if (res.status === 400 || res.status === 409) {
        const body = await res.json();
        setEmailError(inviteErrorMessage(body.error));
        return;
      }
      setSendError("Comprueba tu conexión e inténtalo de nuevo.");
    } catch {
      setSendError("Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setSending(false);
    }
  };

  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Cargando grupo privado">
        <Skeleton className="h-12" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <Notice
        tone="error"
        title="No se ha podido cargar el grupo"
        action={
          <Button variant="tertiary" size="sm" onClick={load}>
            Reintentar
          </Button>
        }
      />
    );
  }

  const { group } = state;
  const organizerShare = organizerShareLabel(group.pricePerPerson, group.organizerPrice);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Text variant="body-sm">
          <strong>{participantsLabel(group.participants)}</strong> ·{" "}
          <strong>{formatPriceCents(group.pricePerPerson)}</strong> por persona
        </Text>
        {organizerShare && <Text variant="body-sm">{organizerShare}</Text>}
        <Text variant="caption-sm" tone="muted">
          {remainingSlotsLabel(group.remainingSlots)} · Capacidad máxima: {group.capacity}
        </Text>
      </div>

      {group.invitations.length > 0 && (
        <dl className="flex min-w-0 flex-col gap-1">
          {group.invitations.map((invitation) => (
            <div
              key={invitation.id}
              className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
            >
              <dt className="min-w-0 break-all">
                <Text as="span" variant="body-sm">
                  {invitation.email}
                </Text>
              </dt>
              <dd className="shrink-0">
                <Text as="span" variant="caption-sm" tone="muted">
                  {invitationStatusLabel[invitation.status]}
                </Text>
              </dd>
            </div>
          ))}
        </dl>
      )}

      {invitedEmail && (
        <Notice icon={<CircleCheck />} title="Invitación enviada">
          Hemos invitado a {invitedEmail} a unirse a tu grupo.
        </Notice>
      )}

      {sendError && (
        <Notice tone="error" title="No se ha podido enviar la invitación">
          {sendError}
        </Notice>
      )}

      <form
        noValidate
        onSubmit={submit}
        className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end"
      >
        <TextInput
          label="Correo del acompañante"
          type="email"
          placeholder="nombre@dominio.com"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setEmailError(undefined);
          }}
          error={emailError}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" disabled={sending} className="sm:h-14">
          {sending ? "Invitando…" : "Invitar"}
        </Button>
      </form>
    </div>
  );
}
