import { useSyncExternalStore } from "react";
import { client } from "./api";

// Avisos sin leer del cliente con sesión. Lo comparten el contador de la cabecera y la
// sección de avisos de /cuenta, para que marcar como leído se vea en los dos al momento.
let unread = 0;
const listeners = new Set<() => void>();

export function setUnreadCount(count: number) {
  unread = Math.max(0, count);
  for (const listener of listeners) listener();
}

/** Pide a la API cuántos avisos quedan sin leer. Si falla, el contador se queda como estaba. */
export async function refreshUnreadCount() {
  try {
    const res = await client.api.notifications.$get();
    if (res.status === 200) setUnreadCount((await res.json()).unreadCount);
  } catch {
    // Sin conexión no se cambia nada: la sección de avisos ya ofrece reintentar.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUnreadCount() {
  return useSyncExternalStore(subscribe, () => unread);
}

export const notificationStatusLabel: Record<string, string> = {
  confirmed: "Confirmada",
  rejected: "Rechazada",
  cancelled: "Anulada",
};
