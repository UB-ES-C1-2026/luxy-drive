import {
  Button,
  ButtonLink,
  CircleCheck,
  formatPriceCents,
  Notice,
  Text,
  TextInput,
} from "@luxydrive/ui";
import { createLink } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { client } from "./api";
import { setSessionUser, useSessionUser } from "./session";
import { parseSeatCount, seatsLeftLabel, sharedSeatsTotal } from "./shared-seats";

const PageButton = createLink(ButtonLink);

type RequestState = "idle" | "sending" | "pending" | "unavailable" | "error";

export type RequestReservationProps = {
  experienceId: number;
  bookingMode?: "private" | "shared";
  availableSeats?: number;
  pricePerSeat?: number;
};

export function RequestReservation({
  experienceId,
  bookingMode = "private",
  availableSeats = 1,
  pricePerSeat = 0,
}: RequestReservationProps) {
  const user = useSessionUser();
  if (user?.role === "provider") return null;
  if (!user) {
    return (
      <PageButton to="/acceso" search={{ redirect: `/experiencias/${experienceId}` }}>
        Inicia sesión para solicitar
      </PageButton>
    );
  }

  return (
    <ClientRequest
      key={`${user.id}-${experienceId}`}
      experienceId={experienceId}
      bookingMode={bookingMode}
      availableSeats={availableSeats}
      pricePerSeat={pricePerSeat}
    />
  );
}

function ClientRequest({
  experienceId,
  bookingMode,
  availableSeats,
  pricePerSeat,
}: Required<RequestReservationProps>) {
  const [state, setState] = useState<RequestState>("idle");
  const [seatsInput, setSeatsInput] = useState("1");
  const [seatsError, setSeatsError] = useState<string>();
  const isShared = bookingMode === "shared";
  const parsed = isShared ? parseSeatCount(seatsInput, availableSeats) : null;

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    let requestedSeats: number | undefined;
    if (isShared) {
      const check = parseSeatCount(seatsInput, availableSeats);
      if (!check.ok) {
        setSeatsError(check.error);
        return;
      }
      requestedSeats = check.seats;
    }

    setSeatsError(undefined);
    setState("sending");
    try {
      const res = await client.api.reservations.$post({
        json:
          requestedSeats === undefined ? { experienceId } : { experienceId, seats: requestedSeats },
      });
      // La sesión la comprueba un middleware: su 401 no aparece en los tipos de la ruta.
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        return;
      }
      if (res.status === 201) {
        setState((await res.json()).status === "pending" ? "pending" : "error");
        return;
      }
      if (res.status === 400) {
        const { error } = await res.json();
        if (error === "invalid_seats") {
          setSeatsError(`Escribe un número entero de plazas entre 1 y ${availableSeats}.`);
          setState("idle");
          return;
        }
        setState("error");
        return;
      }
      if (res.status === 409) {
        const { error } = await res.json();
        if (error === "insufficient_seats") {
          setSeatsError(
            `No quedan tantas plazas libres. Elige como máximo ${seatsLeftLabel(availableSeats)}.`,
          );
          setState("idle");
          return;
        }
        // Ya tenía una solicitud pendiente de esta experiencia.
        setState("pending");
        return;
      }
      // 404: borrador o inexistente. 410: caducada, retirada o ya reservada por otra persona.
      if (res.status === 404 || res.status === 410) {
        setState("unavailable");
        return;
      }
      setState("error");
    } catch {
      setState("error");
    }
  }

  if (state === "pending") {
    return (
      <Notice icon={<CircleCheck />} title="Solicitud pendiente">
        El proveedor ha recibido tu solicitud.
      </Notice>
    );
  }
  if (state === "unavailable") {
    return (
      <Notice title="Esta experiencia ya no está disponible">
        La oferta ha caducado, el anuncio se ha retirado o ya no quedan plazas libres.
      </Notice>
    );
  }
  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex min-w-0 flex-col gap-3"
      aria-busy={state === "sending"}
    >
      {state === "error" && (
        <Notice tone="error" title="No se ha podido comprobar el envío">
          <PageButton to="/cuenta" size="sm" variant="tertiary">
            Consultar mis reservas
          </PageButton>
        </Notice>
      )}
      {isShared && (
        <>
          <TextInput
            label="Plazas"
            type="number"
            inputMode="numeric"
            value={seatsInput}
            onChange={(event) => {
              setSeatsInput(event.target.value);
              setSeatsError(undefined);
            }}
            hint={`Elige entre 1 y ${availableSeats} (${seatsLeftLabel(availableSeats)}).`}
            error={seatsError}
          />
          {parsed?.ok && (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Text variant="body-sm" tone="muted">
                Total ({parsed.seats === 1 ? "1 plaza" : `${parsed.seats} plazas`})
              </Text>
              <Text as="strong" variant="body-md">
                {formatPriceCents(sharedSeatsTotal(pricePerSeat, parsed.seats))}
              </Text>
            </div>
          )}
        </>
      )}
      <Button type="submit" fullWidth disabled={state === "sending"}>
        {state === "sending" ? "Enviando solicitud…" : "Solicitar reserva"}
      </Button>
    </form>
  );
}
