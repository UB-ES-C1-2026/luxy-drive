import {
  AmenityList,
  BookingCard,
  Button,
  ButtonLink,
  CalendarDays,
  Caravan,
  ChevronLeft,
  CircleAlert,
  Container,
  Divider,
  EmptyState,
  formatPrice,
  formatPriceCents,
  Heading,
  HeartButton,
  ListingCard,
  type ListingCategory,
  ListingGrid,
  ListingPhoto,
  Logo,
  Notice,
  OfferBadge,
  Plane,
  RatingDisplay,
  ReviewCard,
  Sailboat,
  Search,
  Skeleton,
  Sparkles,
  Text,
  TextLink,
  TopNav,
  Users,
  VerifiedBadge,
} from "@luxydrive/ui";
import { createFileRoute, createLink, Link, useRouter } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import type { ReactNode } from "react";
import { AccountNav } from "../account-nav";
import { client } from "../api";
import { ensureFavoritesLoaded, useFavorites } from "../favorites";
import { listingImage } from "../listing-image";
import { splitPrice } from "../price";
import { ReportListing } from "../report-listing";
import { RequestReservation } from "../request-reservation";
import { seatsLeftLabel } from "../shared-seats";
import { SiteFooter } from "../site-footer";

type SuggestedExperience = InferResponseType<
  (typeof client.api.experiences)[":id"]["suggestions"]["$get"],
  200
>[number];

async function loadSuggestions(id: string): Promise<SuggestedExperience[]> {
  try {
    const res = await client.api.experiences[":id"].suggestions.$get({ param: { id } });
    if (res.status !== 200) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows.slice(0, 3) : [];
  } catch {
    return [];
  }
}

export const Route = createFileRoute("/experiencias/$id")({
  loader: async ({ params }) => {
    const [res, reviews, suggestions] = await Promise.all([
      client.api.experiences[":id"].$get({ param: { id: params.id } }),
      loadReviews(params.id),
      loadSuggestions(params.id),
      ensureFavoritesLoaded(),
    ]);
    if (res.status === 200) {
      const experience = await res.json();
      return {
        status: "available" as const,
        experience,
        reviews,
        suggestions: suggestions.filter((item) => item.id !== experience.id),
      };
    }
    // 410: existe pero ya no se ofrece. La API no devuelve sus datos, pero sí alternativas.
    if (res.status === 410) return { status: "not_available" as const, reviews, suggestions };
    if (res.status === 404 || res.status === 400) return { status: "not_found" as const };
    throw new Error("experience_unavailable");
  },
  pendingComponent: DetailLoading,
  errorComponent: DetailError,
  component: ExperienceDetail,
});

// Si fallan las valoraciones, el detalle se enseña igual con un aviso para reintentar.
async function loadReviews(id: string) {
  try {
    const res = await client.api.experiences[":id"].reviews.$get({ param: { id } });
    return res.status === 200 ? await res.json() : null;
  } catch {
    return null;
  }
}

type Reviews = Awaited<ReturnType<typeof loadReviews>>;

const BackLink = createLink(TextLink);
const CatalogButton = createLink(ButtonLink);

const categoryLabel: Record<ListingCategory, string> = {
  jet: "Jet privado",
  yacht: "Yate",
  camper: "Autocaravana",
};

const categoryIcon: Record<ListingCategory, ReactNode> = {
  jet: <Plane aria-hidden />,
  yacht: <Sailboat aria-hidden />,
  camper: <Caravan aria-hidden />,
};

const offerBadge = {
  standard: null,
  empty_leg: <OfferBadge icon={<Sparkles aria-hidden />}>Empty leg</OfferBadge>,
  last_minute: <OfferBadge>Última hora</OfferBadge>,
};

// La API manda la fecha en UTC; aquí siempre la enseñamos en hora de Madrid.
const serviceDay = new Intl.DateTimeFormat("es-ES", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Madrid",
});
const serviceTime = new Intl.DateTimeFormat("es-ES", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});
const cardServiceDate = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

function formatService(iso: string) {
  const date = new Date(iso);
  return `${serviceDay.format(date)} · ${serviceTime.format(date)}`;
}

const persons = (n: number) => (n === 1 ? "1 persona" : `${n} personas`);

// Precio por persona con la capacidad completa. Si no sale exacto a céntimos, se dice
// cuántas personas pagan un céntimo menos para que la suma sea el precio total.
function PerPersonPrice({ price, capacity }: { price: number; capacity: number }) {
  const { base, higher, extra } = splitPrice(price, capacity);
  const rest = capacity - extra;

  return (
    <>
      <p>
        {formatPriceCents(extra > 0 ? higher : base)} por persona ({persons(capacity)})
      </p>
      {extra > 0 && (
        <p>
          {rest === 1 ? "1 persona paga" : `${rest} personas pagan`} {formatPriceCents(base)} para
          que la suma sea exactamente el total.
        </p>
      )}
    </>
  );
}

function ExperienceDetail() {
  const result = Route.useLoaderData();
  const { canFavorite, isSaved, toggleFavorite, error: favoriteError } = useFavorites();

  if (result.status === "not_found") {
    return (
      <DetailPage>
        <EmptyState
          icon={<Search aria-hidden />}
          title="No encontramos esta experiencia"
          description="Puede que el enlace esté mal escrito o que la experiencia se haya retirado."
          action={<CatalogButton to="/experiencias">Ver experiencias disponibles</CatalogButton>}
        />
      </DetailPage>
    );
  }

  if (result.status === "not_available") {
    return (
      <DetailPage>
        <EmptyState
          icon={<CircleAlert aria-hidden />}
          title="Esta experiencia ya no está disponible"
          description="La oferta ha caducado, la fecha de servicio ya ha pasado o ya la ha reservado otra persona."
          action={<CatalogButton to="/experiencias">Ver experiencias disponibles</CatalogButton>}
        />
        {/* Se valora cuando el servicio ya ha pasado: sus valoraciones siguen a la vista. */}
        {(result.reviews === null || result.reviews.count > 0) && (
          <div className="mt-12">
            <ReviewsSection reviews={result.reviews} />
          </div>
        )}
        <SuggestedExperiences suggestions={result.suggestions} />
      </DetailPage>
    );
  }

  const { experience, suggestions } = result;
  const isShared = experience.bookingMode === "shared";
  const people = isShared
    ? `${seatsLeftLabel(experience.availableSeats)} de ${experience.capacity}`
    : experience.capacity === 1
      ? "1 persona"
      : `Hasta ${experience.capacity} personas`;

  return (
    <DetailPage backLink>
      {favoriteError && (
        <Notice tone="error" title="No se ha podido actualizar tus favoritos">
          {favoriteError}
        </Notice>
      )}
      {/* Móvil: foto, título, precio y datos. Escritorio: título arriba y precio en el lateral. */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_280px] md:gap-x-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-16">
        <ListingPhoto
          category={experience.category}
          aspect="landscape"
          image={listingImage(experience)}
          className="md:col-start-1 md:row-start-2"
        >
          {(offerBadge[experience.offerType] || isShared) && (
            <div className="absolute top-3 left-3 flex flex-wrap gap-2">
              {offerBadge[experience.offerType]}
              {isShared && (
                <OfferBadge icon={<Users aria-hidden />}>Experiencia compartida</OfferBadge>
              )}
            </div>
          )}
          {canFavorite && (
            <HeartButton
              saved={isSaved(experience.id)}
              onSavedChange={() =>
                void toggleFavorite(experience.id, `/experiencias/${experience.id}`)
              }
              className="absolute top-3 right-3 z-10"
            />
          )}
        </ListingPhoto>

        <div className="flex flex-col gap-1 md:col-span-2 md:row-start-1">
          <Heading as="h1" variant="display-lg" className="break-words">
            {experience.title}
          </Heading>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Text tone="muted">
              {categoryLabel[experience.category]} · {experience.location}
            </Text>
            {experience.verified && <VerifiedBadge />}
          </div>
        </div>

        <BookingCard
          price={isShared ? experience.pricePerSeat : experience.price}
          priceUnit={isShared ? "por plaza" : experience.priceUnit}
          showCents={isShared}
          priceDetail={
            isShared ? (
              <p>
                {seatsLeftLabel(experience.availableSeats)} · Experiencia completa:{" "}
                {formatPrice(experience.price)}
              </p>
            ) : (
              <PerPersonPrice price={experience.price} capacity={experience.capacity} />
            )
          }
          className="md:sticky md:top-6 md:col-start-2 md:row-span-2 md:row-start-2 md:self-start"
        >
          <RequestReservation
            experienceId={experience.id}
            bookingMode={experience.bookingMode}
            availableSeats={experience.availableSeats}
            pricePerSeat={experience.pricePerSeat}
          />
        </BookingCard>

        <div className="flex flex-col gap-8 md:col-start-1 md:row-start-3">
          <AmenityList
            items={[
              { icon: categoryIcon[experience.category], label: experience.vehicle },
              { icon: <Users aria-hidden />, label: people },
              { icon: <CalendarDays aria-hidden />, label: formatService(experience.serviceAt) },
            ]}
          />
          <section className="flex flex-col gap-3">
            <Heading as="h2" variant="display-md">
              Descripción
            </Heading>
            <Text tone="body">{experience.description}</Text>
          </section>
          <ReviewsSection reviews={result.reviews} />
          <ReportListing experienceId={experience.id} />
        </div>
      </div>
      <SuggestedExperiences suggestions={suggestions} />
    </DetailPage>
  );
}

function SuggestedExperiences({ suggestions }: { suggestions: SuggestedExperience[] }) {
  if (suggestions.length === 0) return null;

  return (
    <>
      <Divider />
      <section aria-labelledby="suggested-experiences" className="flex flex-col gap-6">
        <Heading as="h2" id="suggested-experiences" variant="display-md">
          También te puede interesar
        </Heading>
        <ListingGrid>
          {suggestions.map((item) => (
            <li key={item.id}>
              <ListingCard
                category={item.category}
                image={{
                  src: `/images/${item.category}.jpg`,
                  alt: categoryLabel[item.category],
                }}
                badge={offerBadge[item.offerType]}
                title={item.title}
                href={`/experiencias/${item.id}`}
                location={`${categoryLabel[item.category]} · ${item.location}`}
                dates={cardServiceDate.format(new Date(item.serviceAt))}
                price={item.price}
                priceUnit={item.priceUnit}
              />
            </li>
          ))}
        </ListingGrid>
      </section>
    </>
  );
}

const reviewDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  dateStyle: "long",
});

function ReviewsSection({ reviews }: { reviews: Reviews }) {
  const router = useRouter();
  return (
    <section aria-labelledby="reviews" className="flex flex-col gap-6">
      <Heading as="h2" id="reviews" variant="display-md">
        Valoraciones
      </Heading>
      {reviews === null ? (
        <Notice
          tone="error"
          title="No se han podido cargar las valoraciones"
          action={
            <Button variant="tertiary" size="sm" onClick={() => router.invalidate()}>
              Reintentar
            </Button>
          }
        >
          Comprueba tu conexión e inténtalo de nuevo.
        </Notice>
      ) : reviews.average === null || reviews.count === 0 ? (
        <EmptyState
          title="No hay valoraciones todavía"
          description="Aparecerán aquí cuando los clientes hayan disfrutado de esta experiencia."
        />
      ) : (
        <>
          <RatingDisplay value={reviews.average} reviewCount={reviews.count} />
          <ul className="flex flex-col gap-8">
            {reviews.reviews.map((review) => (
              <li key={review.id} className="min-w-0 break-words">
                <ReviewCard
                  rating={review.rating}
                  date={reviewDate.format(new Date(review.createdAt))}
                >
                  {review.comment}
                </ReviewCard>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function DetailLoading() {
  return (
    <DetailPage backLink>
      <section aria-busy="true" aria-label="Cargando experiencia" className="flex flex-col gap-6">
        <Skeleton className="h-7 w-3/4 rounded-sm md:w-1/2" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_280px] md:gap-x-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-16">
          <Skeleton className="aspect-[4/3]" />
          <Skeleton className="h-20" />
        </div>
        <Skeleton className="h-4 w-2/3 rounded-sm" />
        <Skeleton className="h-4 w-1/2 rounded-sm" />
      </section>
    </DetailPage>
  );
}

function DetailError() {
  const router = useRouter();

  return (
    <DetailPage backLink>
      <Notice
        tone="error"
        title="No se ha podido cargar la experiencia"
        action={
          <Button
            variant="tertiary"
            size="sm"
            className="h-auto"
            onClick={() => router.invalidate()}
          >
            Reintentar
          </Button>
        }
      >
        Comprueba tu conexión e inténtalo de nuevo.
      </Notice>
    </DetailPage>
  );
}

function DetailPage({ backLink = false, children }: { backLink?: boolean; children: ReactNode }) {
  return (
    <>
      <TopNav
        brand={
          <Link
            to="/"
            activeOptions={{ exact: true }}
            aria-label="LuxyDrive, inicio"
            className="mb-3 md:mb-0"
          >
            <Logo />
          </Link>
        }
        actions={<AccountNav />}
      />
      <main>
        <Container size="narrow">
          <div className="flex flex-col gap-6 pt-8 pb-section md:pt-section">
            {backLink && (
              <BackLink
                to="/experiencias"
                activeOptions={{ exact: true }}
                className="inline-flex items-center gap-1 self-start"
              >
                <ChevronLeft aria-hidden className="size-4" />
                Volver al catálogo
              </BackLink>
            )}
            {children}
          </div>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
