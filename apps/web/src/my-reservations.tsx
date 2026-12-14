import {
  Button,
  CircleCheck,
  Dialog,
  Divider,
  EmptyState,
  formatPriceCents,
  Heading,
  MessageSquare,
  Notice,
  Skeleton,
  StatusBadge,
  Text,
} from "@luxydrive/ui";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { PayReservation } from "./pay-reservation";
import {
  canCancelReservation,
  canReview,
  formatReservationDate,
  isCancellationWindowClosed,
  isReservationSummary,
  type ReservationSummary,
  reservationStatusLabel,
} from "./reservation";
import { ReservationGroup } from "./reservation-group";
import { prefetchReservationThreads } from "./reservation-messages";
import { ReviewReservation } from "./review-reservation";
import { setSessionUser, useSessionUser } from "./session";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; reservations: ReservationSummary[] };

export function MyReservations() {
  const user = useSessionUser();
  const navigate = useNavigate();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [target, setTarget] = useState<ReservationSummary | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelledTitle, setCancelledTitle] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  // Cargar solo esta sección: la cuenta y el botón de salir siguen disponibles si falla la API.
  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setState({ status: "loading" });
    try {
      const res = await client.api.reservations.$get({}, { init: { signal, cache: "no-store" } });
      if (signal.aborted) return;
      // 401 lo pone el middleware de /api/reservations, así que no está en el tipo de la respuesta.
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (!res.ok) throw new Error("reservations_unavailable");
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.every(isReservationSummary)) {
        throw new Error("invalid_reservations");
      }
      if (user) await prefetchReservationThreads(user.id, rows, signal);
      if (!signal.aborted) setState({ status: "ready", reservations: rows });
    } catch {
      if (!signal.aborted) setState({ status: "error" });
    }
  }, [router, user]);

  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, [refresh]);

  const openCancel = (reservation: ReservationSummary) => {
    setCancelError(null);
    setTarget(reservation);
  };

  const closeCancel = () => {
    if (cancelling) return;
    setTarget(null);
    setCancelError(null);
  };

  const confirmCancel = async () => {
    if (!target) return;
    setCancelError(null);
    setCancelling(true);
    try {
      const res = await client.api.reservations[":id"].cancel.$patch({
        param: { id: String(target.id) },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        setTarget(null);
        await router.invalidate();
        return;
      }
      if (res.status === 200) {
        const updated = await res.json();
        setState((current) =>
          current.status === "ready"
            ? {
                status: "ready",
                reservations: current.reservations.map((item) =>
                  item.id === updated.id ? { ...item, status: updated.status } : item,
                ),
              }
            : current,
        );
        setCancelledTitle(target.experienceTitle);
        setTarget(null);
        return;
      }
      if (res.status === 409) {
        const body = await res.json();
        if (body.error === "cancellation_window_closed") {
          setCancelError(
            "El plazo de cancelación ha vencido. Solo puedes anular reservas confirmadas hasta 24 horas antes del servicio.",
          );
          return;
        }
        setTarget(null);
        await refresh();
        return;
      }
      setCancelError("Comprueba tu conexión e inténtalo de nuevo.");
    } catch {
      setCancelError("Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <section
      aria-labelledby="my-reservations"
      aria-busy={state.status === "loading"}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading as="h2" id="my-reservations" variant="display-sm">
          Mis reservas
        </Heading>
        {state.status === "ready" && (
          <Button variant="tertiary" size="sm" onClick={refresh}>
            Actualizar
          </Button>
        )}
      </div>
      {cancelledTitle && (
        <Notice icon={<CircleCheck />} title="Reserva anulada">
          Has anulado «{cancelledTitle}».
        </Notice>
      )}
      {state.status === "loading" && (
        <div role="status" aria-label="Cargando mis reservas">
          <Skeleton className="h-16" />
        </div>
      )}
      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar tus reservas"
          action={
            <Button variant="tertiary" size="sm" onClick={refresh}>
              Reintentar
            </Button>
          }
        />
      )}
      {state.status === "ready" &&
        (state.reservations.length === 0 ? (
          <EmptyState title="Aún no tienes reservas" />
        ) : (
          <ul aria-label="Mis reservas" className="flex flex-col gap-5">
            {state.reservations.map((request, index) => {
              const cancellable = canCancelReservation(request);
              const windowClosed = isCancellationWindowClosed(request);
              return (
                <li key={request.id} className="flex min-w-0 flex-col gap-3">
                  {index > 0 && <Divider tone="soft" />}
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 max-w-full flex-col gap-1">
                      <Heading as="h3" variant="title-md" className="break-words">
                        {request.experienceTitle}
                      </Heading>
                      <Text variant="body-sm" tone="muted">
                        <time dateTime={request.serviceAt}>
                          {formatReservationDate(request.serviceAt)}
                        </time>
                        {request.seats !== undefined && request.seats > 1
                          ? ` · ${request.seats} plazas`
                          : ""}
                        {request.price !== undefined ? ` · ${formatPriceCents(request.price)}` : ""}
                      </Text>
                      {request.payment && (
                        <Text variant="body-sm" tone="muted" className="break-words">
                          Referencia {request.payment.reference} · Pagada el{" "}
                          <time dateTime={request.payment.paidAt}>
                            {formatReservationDate(request.payment.paidAt)}
                          </time>
                        </Text>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <Text as="strong" variant="body-sm">
                        {reservationStatusLabel[request.status]}
                        {request.review && " · Valorada"}
                      </Text>
                      {request.payment && <StatusBadge icon={<CircleCheck />}>Pagada</StatusBadge>}
                      {request.status === "confirmed" && !request.payment && (
                        <PayReservation reservation={request} onDone={refresh} />
                      )}
                      {canReview(request) && (
                        <ReviewReservation reservation={request} onDone={refresh} />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<MessageSquare aria-hidden className="size-4" />}
                      onClick={() =>
                        void navigate({
                          to: "/reservas/$id",
                          params: { id: String(request.id) },
                        })
                      }
                    >
                      Mensajes
                    </Button>
                    {cancellable && (
                      <Button variant="secondary" size="sm" onClick={() => openCancel(request)}>
                        Anular reserva
                      </Button>
                    )}
                  </div>
                  {windowClosed && (
                    <Text variant="body-sm" tone="muted">
                      El plazo de cancelación ha vencido. Las reservas confirmadas solo se pueden
                      anular hasta 24 horas antes del servicio.
                    </Text>
                  )}
                  {(request.status === "pending" || request.status === "confirmed") && (
                    <ReservationGroup reservationId={request.id} />
                  )}
                </li>
              );
            })}
          </ul>
        ))}
      <Dialog
        open={target !== null}
        onClose={closeCancel}
        title="¿Anular esta reserva?"
        footer={
          <>
            <Button variant="tertiary" onClick={closeCancel} disabled={cancelling}>
              Cancelar
            </Button>
            <Button onClick={confirmCancel} disabled={cancelling}>
              {cancelling ? "Anulando…" : "Sí, anular"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {target && (
            <Text className="break-words">
              {target.status === "confirmed"
                ? `Si anulas «${target.experienceTitle}», dejará de estar reservada a tu nombre y volverá a estar disponible si su fecha y oferta siguen vigentes.`
                : `Si anulas tu solicitud para «${target.experienceTitle}», pasará a estado anulada y podrás volver a solicitarla mientras siga disponible.`}
            </Text>
          )}
          {cancelError && (
            <Notice tone="error" title="No se ha podido anular la reserva">
              {cancelError}
            </Notice>
          )}
        </div>
      </Dialog>
    </section>
  );
}
