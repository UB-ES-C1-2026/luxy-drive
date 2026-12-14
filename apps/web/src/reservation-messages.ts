import type { InferResponseType } from "hono/client";
import { client } from "./api";
import type { ReservationStatus } from "./reservation";

export type ReservationMessage = InferResponseType<
  (typeof client.api.reservations)[":id"]["messages"]["$get"],
  200
>[number];

export type ReservationThreadMeta = {
  id: number;
  experienceTitle: string;
  serviceAt: string;
  status: ReservationStatus;
  clientName?: string;
};

export type CachedReservationThread = {
  userId: number;
  messages: ReservationMessage[];
  meta?: ReservationThreadMeta;
};

export const MAX_MESSAGE_LENGTH = 1000;

export function validateMessageBody(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "Escribe un mensaje antes de enviarlo.";
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return "El mensaje no puede superar los 1.000 caracteres.";
  }
  return null;
}

const cache = new Map<number, CachedReservationThread>();

export function getCachedReservationThread(
  reservationId: number,
  userId: number,
): CachedReservationThread | undefined {
  const entry = cache.get(reservationId);
  return entry?.userId === userId ? entry : undefined;
}

export function setCachedReservationThread(
  reservationId: number,
  userId: number,
  messages: ReservationMessage[],
  meta?: ReservationThreadMeta,
) {
  const existing = cache.get(reservationId);
  cache.set(reservationId, {
    userId,
    messages,
    meta: meta ?? (existing?.userId === userId ? existing.meta : undefined),
  });
}

export function clearReservationThreadCache() {
  cache.clear();
}

export async function prefetchReservationThreads(
  userId: number,
  reservations: ReservationThreadMeta[],
  signal?: AbortSignal,
): Promise<void> {
  await Promise.all(
    reservations.map(async (meta) => {
      try {
        const res = await client.api.reservations[":id"].messages.$get(
          { param: { id: String(meta.id) } },
          { init: { signal, cache: "no-store" } },
        );
        if (!res.ok) return;
        const messages = await res.json();
        setCachedReservationThread(meta.id, userId, messages, meta);
      } catch {
        // Si falla la precarga, la página /reservas/$id volverá a solicitarlos.
      }
    }),
  );
}
