import {
  Button,
  ButtonLink,
  EmptyState,
  Heading,
  Heart,
  ListingCard,
  type ListingCategory,
  ListingGrid,
  Notice,
  OfferBadge,
  Skeleton,
  Sparkles,
} from "@luxydrive/ui";
import { createLink, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import { clearFavorites, type FavoriteExperience, markFavorite, setFavoriteIds } from "./favorites";
import { setSessionUser, useSessionUser } from "./session";

const PageButton = createLink(ButtonLink);

const categoryLabel: Record<ListingCategory, string> = {
  jet: "Jet privado",
  yacht: "Yate",
  camper: "Autocaravana",
};

const offerBadge = {
  standard: null,
  empty_leg: <OfferBadge icon={<Sparkles aria-hidden />}>Empty leg</OfferBadge>,
  last_minute: <OfferBadge>Última hora</OfferBadge>,
};

const serviceDate = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; favorites: FavoriteExperience[] };

export function MyFavorites() {
  const user = useSessionUser();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [removeError, setRemoveError] = useState(false);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setState({ status: "loading" });
    setRemoveError(false);
    try {
      const res = await client.api.favorites.$get({}, { init: { signal, cache: "no-store" } });
      if (signal.aborted) return;
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        clearFavorites();
        await router.invalidate();
        return;
      }
      if (!res.ok) throw new Error("favorites_unavailable");
      const rows = await res.json();
      if (!signal.aborted) {
        if (user) {
          setFavoriteIds(
            user.id,
            rows.map((item) => item.id),
          );
        }
        setState({ status: "ready", favorites: rows });
      }
    } catch {
      if (!signal.aborted) setState({ status: "error" });
    }
  }, [router, user]);

  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, [refresh]);

  const remove = async (experienceId: number) => {
    setRemoveError(false);
    try {
      const res = await client.api.favorites[":experienceId"].$delete({
        param: { experienceId: String(experienceId) },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        clearFavorites();
        await router.invalidate();
        return;
      }
      if (!res.ok) {
        setRemoveError(true);
        return;
      }
      if (user) markFavorite(user.id, experienceId, false);
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              favorites: current.favorites.filter((item) => item.id !== experienceId),
            }
          : current,
      );
    } catch {
      setRemoveError(true);
    }
  };

  return (
    <section
      aria-labelledby="my-favorites"
      aria-busy={state.status === "loading"}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading as="h2" id="my-favorites" variant="display-sm">
          Mis favoritos
        </Heading>
        {state.status === "ready" && (
          <Button variant="tertiary" size="sm" onClick={refresh}>
            Actualizar
          </Button>
        )}
      </div>
      {removeError && (
        <Notice tone="error" title="No se ha podido quitar de favoritos">
          Comprueba tu conexión e inténtalo de nuevo.
        </Notice>
      )}
      {state.status === "loading" && (
        <div role="status" aria-label="Cargando mis favoritos">
          <Skeleton className="h-16" />
        </div>
      )}
      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se han podido cargar tus favoritos"
          action={
            <Button variant="tertiary" size="sm" onClick={refresh}>
              Reintentar
            </Button>
          }
        />
      )}
      {state.status === "ready" &&
        (state.favorites.length === 0 ? (
          <EmptyState
            icon={<Heart aria-hidden />}
            title="Aún no tienes favoritos"
            description="Guarda las experiencias que te interesen pulsando el corazón para volver a ellas cuando quieras."
            action={
              <PageButton to="/experiencias" variant="secondary">
                Ver experiencias
              </PageButton>
            }
          />
        ) : (
          <ListingGrid>
            {state.favorites.map((experience) => (
              <li key={experience.id}>
                <ListingCard
                  category={experience.category}
                  image={{
                    src: `/images/${experience.category}.jpg`,
                    alt: categoryLabel[experience.category],
                  }}
                  badge={offerBadge[experience.offerType]}
                  title={experience.title}
                  href={`/experiencias/${experience.id}`}
                  location={`${categoryLabel[experience.category]} · ${experience.location}`}
                  dates={serviceDate.format(new Date(experience.serviceAt))}
                  price={experience.price}
                  priceUnit={experience.priceUnit}
                  saved={true}
                  onSavedChange={() => void remove(experience.id)}
                />
              </li>
            ))}
          </ListingGrid>
        ))}
    </section>
  );
}
