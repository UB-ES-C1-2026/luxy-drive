import { useNavigate } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { client } from "./api";
import { loadSession, setSessionUser, useSessionUser } from "./session";

export type FavoriteExperience = InferResponseType<typeof client.api.favorites.$get, 200>[number];

type StoreState = {
  userId: number | null;
  ids: Set<number>;
};

let state: StoreState = { userId: null, ids: new Set() };
let inFlight: { userId: number; promise: Promise<void> } | null = null;
const pending = new Set<number>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setFavoriteIds(userId: number, ids: Iterable<number>) {
  state = { userId, ids: new Set(ids) };
  emit();
}

export function clearFavorites() {
  if (state.userId === null && state.ids.size === 0) return;
  state = { userId: null, ids: new Set() };
  inFlight = null;
  pending.clear();
  emit();
}

export function markFavorite(userId: number, experienceId: number, saved: boolean) {
  const next = new Set(state.userId === userId ? state.ids : []);
  if (saved) next.add(experienceId);
  else next.delete(experienceId);
  state = { userId, ids: next };
  emit();
}

/** Carga los favoritos del cliente actual si aún no están en memoria para esta cuenta. */
export async function ensureFavoritesLoaded(): Promise<void> {
  const user = await loadSession();
  if (user?.role !== "client") {
    clearFavorites();
    return;
  }
  if (state.userId === user.id) return;
  if (inFlight?.userId === user.id) return inFlight.promise;

  const userId = user.id;
  const promise = client.api.favorites
    .$get({}, { init: { cache: "no-store" } })
    .then(async (res) => {
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        clearFavorites();
        return;
      }
      if (!res.ok) return;
      const items = await res.json();
      setFavoriteIds(
        userId,
        items.map((item) => item.id),
      );
    })
    .catch(() => {
      // Si falla la carga inicial, las tarjetas siguen visibles y se reintentará al pulsar.
    })
    .finally(() => {
      if (inFlight?.userId === userId) inFlight = null;
    });

  inFlight = { userId, promise };
  return promise;
}

export function useFavorites() {
  const user = useSessionUser();
  const navigate = useNavigate();
  const snapshot = useSyncExternalStore(subscribe, () => state);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role !== "client") {
      clearFavorites();
      return;
    }
    void ensureFavoritesLoaded();
  }, [user]);

  const canFavorite = user?.role !== "provider";
  const isSaved = useCallback(
    (experienceId: number) =>
      user?.role === "client" && snapshot.userId === user.id && snapshot.ids.has(experienceId),
    [snapshot, user],
  );

  const toggleFavorite = useCallback(
    async (experienceId: number, redirectTo: string) => {
      setError(null);
      if (!user) {
        await navigate({ to: "/acceso", search: { redirect: redirectTo } });
        return;
      }
      if (user.role !== "client" || pending.has(experienceId)) return;

      const currentlySaved = state.userId === user.id && state.ids.has(experienceId);
      pending.add(experienceId);
      try {
        const res = currentlySaved
          ? await client.api.favorites[":experienceId"].$delete({
              param: { experienceId: String(experienceId) },
            })
          : await client.api.favorites[":experienceId"].$post({
              param: { experienceId: String(experienceId) },
            });
        const status: number = res.status;
        if (status === 401) {
          setSessionUser(null);
          clearFavorites();
          await navigate({ to: "/acceso", search: { redirect: redirectTo } });
          return;
        }
        if (res.ok) {
          markFavorite(user.id, experienceId, !currentlySaved);
          return;
        }
        setError(
          currentlySaved
            ? "No se ha podido quitar de favoritos. Comprueba tu conexión e inténtalo de nuevo."
            : "No se ha podido guardar en favoritos. Comprueba tu conexión e inténtalo de nuevo.",
        );
      } catch {
        setError(
          currentlySaved
            ? "No se ha podido quitar de favoritos. Comprueba tu conexión e inténtalo de nuevo."
            : "No se ha podido guardar en favoritos. Comprueba tu conexión e inténtalo de nuevo.",
        );
      } finally {
        pending.delete(experienceId);
      }
    },
    [navigate, user],
  );

  return { canFavorite, isSaved, toggleFavorite, error };
}
