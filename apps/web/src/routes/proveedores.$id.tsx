import {
  Avatar,
  Button,
  ButtonLink,
  ChevronLeft,
  Container,
  Divider,
  EmptyState,
  Heading,
  Logo,
  Notice,
  Phone,
  Search,
  Section,
  Skeleton,
  Text,
  TextLink,
  TopNav,
  VerifiedBadge,
} from "@luxydrive/ui";
import { createFileRoute, createLink, Link, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AccountNav } from "../account-nav";
import { client } from "../api";

export const Route = createFileRoute("/proveedores/$id")({
  loader: async ({ params }) => {
    const res = await client.api.providers[":id"].$get({ param: { id: params.id } });
    if (res.status === 200) return { status: "ok" as const, provider: await res.json() };
    if (res.status === 400 || res.status === 404) return { status: "not_found" as const };
    throw new Error("provider_unavailable");
  },
  pendingComponent: PublicProviderLoading,
  errorComponent: PublicProviderError,
  component: PublicProviderProfile,
});

const BackLink = createLink(TextLink);
const CatalogButton = createLink(ButtonLink);

function PublicProviderProfile() {
  const data = Route.useLoaderData();

  if (data.status === "not_found") {
    return (
      <PublicProviderPage>
        <EmptyState
          icon={<Search aria-hidden />}
          title="No encontramos este proveedor"
          description="Puede que el enlace esté mal escrito o que la cuenta ya no exista."
          action={<CatalogButton to="/experiencias">Ver experiencias disponibles</CatalogButton>}
        />
      </PublicProviderPage>
    );
  }

  const { provider } = data;
  const displayName = provider.tradeName ?? provider.name;

  return (
    <PublicProviderPage backLink>
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={displayName} size="lg" />
          <div className="flex min-w-0 flex-col gap-1">
            <Heading as="h1" variant="display-xl" className="min-w-0 break-words">
              {displayName}
            </Heading>
            {provider.verified && <VerifiedBadge />}
          </div>
        </div>

        {provider.description && (
          <Text tone="body" className="break-words whitespace-pre-line">
            {provider.description}
          </Text>
        )}

        {provider.phone && (
          <>
            <Divider />
            <dl className="flex flex-col gap-1">
              <dt>
                <Text as="span" variant="caption" tone="muted">
                  Teléfono de contacto
                </Text>
              </dt>
              <dd className="flex items-center gap-2">
                <Phone aria-hidden className="size-4" />
                <Text as="span">{provider.phone}</Text>
              </dd>
            </dl>
          </>
        )}
      </div>
    </PublicProviderPage>
  );
}

function PublicProviderLoading() {
  return (
    <PublicProviderPage backLink>
      <div
        role="status"
        aria-busy="true"
        aria-label="Cargando perfil del proveedor"
        className="flex flex-col gap-6"
      >
        <div className="flex items-center gap-4">
          <Skeleton className="size-16 rounded-full" />
          <Skeleton className="h-8 w-48" />
        </div>
        <Skeleton className="h-24" />
      </div>
    </PublicProviderPage>
  );
}

function PublicProviderError() {
  const router = useRouter();
  return (
    <PublicProviderPage backLink>
      <Notice
        tone="error"
        title="No se ha podido cargar el perfil del proveedor"
        action={
          <Button variant="tertiary" size="sm" onClick={() => router.invalidate()}>
            Reintentar
          </Button>
        }
      >
        Comprueba tu conexión e inténtalo de nuevo.
      </Notice>
    </PublicProviderPage>
  );
}

function PublicProviderPage({
  backLink = false,
  children,
}: {
  backLink?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <TopNav
        brand={
          <Link to="/" aria-label="LuxyDrive, inicio" className="mb-3 md:mb-0">
            <Logo />
          </Link>
        }
        actions={<AccountNav />}
      />
      <main>
        <Container size="narrow">
          <Section className="flex flex-col gap-6">
            {backLink && (
              <BackLink to="/experiencias" className="inline-flex items-center gap-1 self-start">
                <ChevronLeft aria-hidden className="size-4" />
                Volver al catálogo
              </BackLink>
            )}
            {children}
          </Section>
        </Container>
      </main>
    </>
  );
}
