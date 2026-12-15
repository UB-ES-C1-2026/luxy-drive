import { Button, EmptyState, Heading, NewTag, Notice, Skeleton, Switch, Text } from "@luxydrive/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { notificationStatusLabel, setUnreadCount } from "./notifications";
import { formatReservationDate } from "./reservation";
import { setSessionUser } from "./session";

type Notification = {
  id: number;
  experienceTitle: string;
  status: string;
  createdAt: string;
  read: boolean;
};

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; notifications: Notification[]; enabled: boolean };

const actionFailed = "No se ha podido guardar el cambio";

/** Avisos de cambios en las reservas del cliente (US-024), en /cuenta. */
export function MyNotifications() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setState({ status: "loading" });
    try {
      const res = await client.api.notifications.$get();
      if (request !== latest.current) return;
      const status: number = res.status;
      if (status === 401) return setSessionUser(null);
      if (res.status !== 200) return setState({ status: "error" });
      const body = await res.json();
      setUnreadCount(body.unreadCount);
      setState({
        status: "ready",
        notifications: body.notifications,
        enabled: body.preferences.reservationChanges,
      });
    } catch {
      if (request === latest.current) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = (change: (ready: Extract<State, { status: "ready" }>) => State) =>
    setState((current) => (current.status === "ready" ? change(current) : current));

  // Marca como leídos en pantalla y en el contador antes de esperar a la API.
  const markRead = async (ids: number[] | "all") => {
    if (state.status !== "ready") return;
    const previous = state;
    const isTarget = (n: Notification) => ids === "all" || ids.includes(n.id);
    const notifications = state.notifications.map((n) => (isTarget(n) ? { ...n, read: true } : n));
    update((ready) => ({ ...ready, notifications }));
    setUnreadCount(notifications.filter((n) => !n.read).length);
    setFailed(false);
    setBusy(true);
    try {
      const res =
        ids === "all"
          ? await client.api.notifications["read-all"].$patch()
          : await client.api.notifications[":id"].read.$patch({ param: { id: String(ids[0]) } });
      if (!res.ok) throw new Error("mark_read_failed");
      const body = await res.json();
      if ("unreadCount" in body) setUnreadCount(body.unreadCount);
    } catch {
      setState(previous);
      setUnreadCount(previous.notifications.filter((n) => !n.read).length);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (enabled: boolean) => {
    update((ready) => ({ ...ready, enabled }));
    setFailed(false);
    setBusy(true);
    try {
      const res = await client.api.notifications.preferences.$patch({
        json: { reservationChanges: enabled },
      });
      if (!res.ok) throw new Error("preferences_failed");
    } catch {
      update((ready) => ({ ...ready, enabled: !enabled }));
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const unread = state.status === "ready" ? state.notifications.filter((n) => !n.read).length : 0;

  return (
    <section aria-labelledby="avisos" className="flex min-w-0 scroll-mt-24 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading as="h2" id="avisos" variant="display-sm">
          Avisos
        </Heading>
        {unread > 0 && (
          <Button variant="tertiary" size="sm" disabled={busy} onClick={() => markRead("all")}>
            Marcar todos como leídos
          </Button>
        )}
      </div>
      {state.status === "loading" && (
        <div role="status" aria-label="Cargando avisos">
          <Skeleton className="h-16" />
        </div>
      )}
      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar tus avisos"
          action={
            <Button variant="tertiary" size="sm" onClick={load}>
              Reintentar
            </Button>
          }
        >
          Comprueba tu conexión e inténtalo de nuevo.
        </Notice>
      )}
      {state.status === "ready" && (
        <>
          <Switch
            label="Avisos de reservas"
            hint="Te avisamos aquí cuando el proveedor confirma o rechaza una solicitud."
            checked={state.enabled}
            disabled={busy}
            onChange={(event) => toggle(event.target.checked)}
          />
          {failed && (
            <Notice tone="error" title={actionFailed}>
              Comprueba tu conexión e inténtalo de nuevo.
            </Notice>
          )}
          {state.notifications.length === 0 ? (
            <EmptyState
              title="No hay avisos"
              description="Cuando cambie el estado de una de tus reservas, lo verás aquí."
            />
          ) : (
            <ul aria-label="Avisos" className="flex flex-col gap-5">
              {state.notifications.map((notification) => (
                <li
                  key={notification.id}
                  className="flex min-w-0 flex-col items-start gap-2 md:flex-row md:justify-between"
                >
                  <div className="flex min-w-0 max-w-full flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!notification.read && <NewTag />}
                      <Heading as="h3" variant="title-md" className="break-words">
                        {notification.experienceTitle}
                      </Heading>
                    </div>
                    <Text variant="body-sm">
                      Nuevo estado:{" "}
                      <strong>
                        {notificationStatusLabel[notification.status] ?? notification.status}
                      </strong>
                    </Text>
                    <Text variant="body-sm" tone="muted">
                      <time dateTime={notification.createdAt}>
                        {formatReservationDate(notification.createdAt)}
                      </time>
                      {notification.read && " · Leído"}
                    </Text>
                  </div>
                  {!notification.read && (
                    <Button
                      variant="tertiary"
                      size="sm"
                      disabled={busy}
                      onClick={() => markRead([notification.id])}
                    >
                      Marcar como leído
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
