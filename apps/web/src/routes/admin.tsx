import {
  BadgeCheck,
  Button,
  ButtonLink,
  CircleCheck,
  Container,
  Dialog,
  EmptyState,
  Heading,
  Logo,
  Notice,
  Section,
  ShieldCheck,
  Skeleton,
  SurfaceCard,
  Text,
  TextArea,
  TopNav,
  User,
} from "@luxydrive/ui";
import { createFileRoute, createLink, Link, redirect, useRouter } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { type FormEvent, type ReactNode, useState } from "react";
import { AccountNav } from "../account-nav";
import { AdminClientVerifications } from "../admin-client-verifications";
import { client } from "../api";
import { AdminReports } from "../report-moderation";
import { formatReservationDate } from "../reservation";
import { loadSession, setSessionUser, useSessionUser } from "../session";

type QueueItem = InferResponseType<
  typeof client.api.admin.verifications.providers.$get,
  200
>[number];

export const Route = createFileRoute("/admin")({
  beforeLoad: async ({ location }) => {
    if (!(await loadSession())) {
      throw redirect({ to: "/acceso", search: { redirect: location.href } });
    }
  },
  gcTime: 0,
  loader: async ({ location }) => {
    const user = await loadSession();
    if (user?.role !== "admin") return { status: "forbidden" as const };
    const res = await client.api.admin.verifications.providers.$get(
      {},
      { init: { cache: "no-store" } },
    );
    const status: number = res.status;
    if (status === 401) {
      setSessionUser(null);
      throw redirect({ to: "/acceso", search: { redirect: location.href } });
    }
    if (status === 403) return { status: "forbidden" as const };
    if (!res.ok) throw new Error("admin_queue_unavailable");
    return { status: "ok" as const, items: await res.json() };
  },
  pendingComponent: AdminLoading,
  errorComponent: AdminError,
  component: AdminPanel,
});

const PageButton = createLink(ButtonLink);

const statusLabel = {
  unverified: "Sin verificar",
  pending: "Pendiente de revisión",
  verified: "Verificado",
  rejected: "Rechazada",
} as const;

function AdminPanel() {
  const user = useSessionUser();
  const data = Route.useLoaderData();
  const router = useRouter();
  const [savingId, setSavingId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<QueueItem | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [feedback, setFeedback] = useState<{
    tone: "info" | "error";
    title: string;
    body?: string;
  } | null>(null);

  if (user?.role !== "admin" || data.status === "forbidden") {
    return (
      <AdminPage>
        <EmptyState
          icon={<User aria-hidden />}
          title="Esta zona es solo para administradores"
          description="Tu cuenta no tiene permisos de administración para revisar verificaciones."
          action={
            <PageButton to="/experiencias" variant="secondary">
              Ver experiencias
            </PageButton>
          }
        />
      </AdminPage>
    );
  }

  const resolve = async (
    id: number,
    body: { status: "verified" } | { status: "rejected"; reason: string },
  ) => {
    setSavingId(id);
    setFeedback(null);
    try {
      const res = await client.api.admin.verifications.providers[":id"].$patch({
        param: { id: String(id) },
        json: body,
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return false;
      }
      if (res.status === 200) {
        setFeedback({
          tone: "info",
          title: body.status === "verified" ? "Proveedor verificado" : "Solicitud rechazada",
          body:
            body.status === "verified"
              ? "El proveedor ya muestra el distintivo «Proveedor verificado»."
              : "El proveedor podrá ver el motivo en su perfil.",
        });
        await router.invalidate({ sync: true });
        return true;
      }
      if (res.status === 400) {
        setReasonError("Escribe el motivo del rechazo (hasta 500 caracteres).");
        return false;
      }
      if (res.status === 409) {
        setFeedback({
          tone: "info",
          title: "La solicitud ya estaba resuelta",
          body: "Hemos actualizado la lista con el estado actual.",
        });
        await router.invalidate({ sync: true });
        return true;
      }
      setFeedback({
        tone: "error",
        title: "No se ha podido guardar la resolución",
        body: "Comprueba tu conexión e inténtalo de nuevo.",
      });
      return false;
    } catch {
      setFeedback({
        tone: "error",
        title: "No se ha podido guardar la resolución",
        body: "Comprueba tu conexión e inténtalo de nuevo.",
      });
      return false;
    } finally {
      setSavingId(null);
    }
  };

  const openReject = (item: QueueItem) => {
    setRejectTarget(item);
    setReason("");
    setReasonError(undefined);
  };

  const closeReject = () => {
    if (savingId !== null) return;
    setRejectTarget(null);
    setReason("");
    setReasonError(undefined);
  };

  const submitReject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rejectTarget) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError("Escribe el motivo del rechazo.");
      return;
    }
    if (trimmed.length > 500) {
      setReasonError("El motivo admite hasta 500 caracteres.");
      return;
    }
    const ok = await resolve(rejectTarget.id, { status: "rejected", reason: trimmed });
    if (ok) {
      setRejectTarget(null);
      setReason("");
    }
  };

  return (
    <AdminPage
      title="Panel de administración"
      subtitle="Revisa y resuelve las solicitudes pendientes."
    >
      {feedback && (
        <Notice
          tone={feedback.tone}
          icon={feedback.tone === "info" ? <CircleCheck /> : undefined}
          title={feedback.title}
        >
          {feedback.body}
        </Notice>
      )}
      <section
        aria-labelledby="provider-verifications-heading"
        className="flex min-w-0 flex-col gap-4"
      >
        <Heading as="h2" id="provider-verifications-heading" variant="display-sm">
          Verificaciones de proveedores
        </Heading>
        {data.items.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck aria-hidden />}
            title="No hay solicitudes de verificación"
            description="Las solicitudes enviadas por los proveedores aparecerán aquí."
          />
        ) : (
          <ul aria-label="Verificaciones de proveedores" className="flex flex-col gap-4">
            {data.items.map((item) => (
              <li key={item.id} className="min-w-0">
                <SurfaceCard className="flex min-w-0 flex-col gap-3">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <Heading as="h3" variant="title-md" className="break-words">
                        {item.tradeName ?? item.name}
                      </Heading>
                      <Text variant="body-sm" tone="muted" className="break-words">
                        Razón social: {item.legalName} · CIF: {item.taxId}
                      </Text>
                      <Text variant="caption-sm" tone="muted">
                        Enviada el{" "}
                        <time dateTime={item.submittedAt}>
                          {formatReservationDate(item.submittedAt)}
                        </time>
                      </Text>
                    </div>
                    <Text as="strong" variant="body-sm">
                      {statusLabel[item.status]}
                    </Text>
                  </div>
                  {item.status === "rejected" && item.reason && (
                    <Text variant="body-sm" tone="muted" className="break-words">
                      Motivo: {item.reason}
                    </Text>
                  )}
                  {item.status === "pending" && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        icon={<BadgeCheck aria-hidden className="size-4" />}
                        disabled={savingId !== null}
                        onClick={() => void resolve(item.id, { status: "verified" })}
                      >
                        {savingId === item.id ? "Aprobando…" : "Aprobar"}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={savingId !== null}
                        onClick={() => openReject(item)}
                      >
                        Rechazar
                      </Button>
                    </div>
                  )}
                </SurfaceCard>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminClientVerifications />

      <Dialog open={rejectTarget !== null} onClose={closeReject} title="Rechazar verificación">
        {rejectTarget && (
          <form noValidate onSubmit={submitReject} className="flex min-w-0 flex-col gap-4">
            <Text className="break-words">
              Indica por qué se rechaza la verificación de «
              {rejectTarget.tradeName ?? rejectTarget.name}». El proveedor verá este motivo en su
              perfil.
            </Text>
            <TextArea
              label="Motivo del rechazo"
              rows={3}
              placeholder="Explica qué datos deben corregirse…"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(undefined);
              }}
              error={reasonError}
              required
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="tertiary" onClick={closeReject} disabled={savingId !== null}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingId !== null}>
                {savingId === rejectTarget.id ? "Rechazando…" : "Confirmar rechazo"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <AdminReports />
    </AdminPage>
  );
}

function AdminLoading() {
  return (
    <AdminPage title="Panel de administración">
      <div
        role="status"
        aria-busy="true"
        aria-label="Cargando verificaciones"
        className="flex flex-col gap-4"
      >
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    </AdminPage>
  );
}

function AdminError() {
  const router = useRouter();
  return (
    <AdminPage title="Panel de administración">
      <Notice
        tone="error"
        title="No se han podido cargar las verificaciones"
        action={
          <Button variant="tertiary" size="sm" onClick={() => router.invalidate()}>
            Reintentar
          </Button>
        }
      >
        Comprueba tu conexión e inténtalo de nuevo.
      </Notice>
    </AdminPage>
  );
}

function AdminPage({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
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
            {title && (
              <div className="flex flex-col gap-1">
                <Heading as="h1" variant="display-xl" className="break-words">
                  {title}
                </Heading>
                {subtitle && <Text tone="muted">{subtitle}</Text>}
              </div>
            )}
            {children}
          </Section>
        </Container>
      </main>
    </>
  );
}
