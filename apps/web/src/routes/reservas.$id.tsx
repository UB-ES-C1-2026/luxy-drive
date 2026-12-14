import {
  Button,
  ButtonLink,
  ChevronLeft,
  Container,
  ConversationCard,
  EmptyState,
  Heading,
  Logo,
  MessageComposer,
  MessageItem,
  MessageList,
  MessageSquare,
  Notice,
  Section,
  Skeleton,
  StatusPill,
  Text,
  TextLink,
  TopNav,
  User,
} from "@luxydrive/ui";
import { createFileRoute, createLink, Link, redirect, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AccountNav } from "../account-nav";
import { client } from "../api";
import {
  formatReservationDate,
  isReservationSummary,
  reservationStatusLabel,
} from "../reservation";
import {
  getCachedReservationThread,
  type ReservationMessage,
  type ReservationThreadMeta,
  setCachedReservationThread,
  validateMessageBody,
} from "../reservation-messages";
import { loadSession, setSessionUser, useSessionUser } from "../session";

const positiveInt = /^[1-9]\d{0,14}$/;

async function loadMeta(
  reservationId: number,
  role: "client" | "provider" | "admin",
  signal?: AbortSignal,
): Promise<ReservationThreadMeta | undefined> {
  // Un admin no participa en ninguna reserva, así que no hay datos que mostrarle.
  if (role === "admin") return undefined;
  try {
    if (role === "client") {
      const res = await client.api.reservations.$get({}, { init: { signal, cache: "no-store" } });
      if (!res.ok) return undefined;
      const rows = await res.json();
      if (!Array.isArray(rows)) return undefined;
      const match = rows.find((row) => isReservationSummary(row) && row.id === reservationId);
      return match && isReservationSummary(match) ? match : undefined;
    }
    const res = await client.api.provider.reservations.$get(
      {},
      { init: { signal, cache: "no-store" } },
    );
    if (!res.ok) return undefined;
    const rows = await res.json();
    const match = rows.find((row) => row.id === reservationId);
    if (!match) return undefined;
    return {
      id: match.id,
      experienceTitle: match.experienceTitle,
      serviceAt: match.serviceAt,
      status: match.status,
      clientName: match.clientName,
    };
  } catch {
    return undefined;
  }
}

export const Route = createFileRoute("/reservas/$id")({
  beforeLoad: async ({ location }) => {
    if (!(await loadSession())) {
      throw redirect({ to: "/acceso", search: { redirect: location.href } });
    }
  },
  gcTime: 0,
  loader: async ({ params, abortController, location }) => {
    const user = await loadSession();
    if (!user) throw redirect({ to: "/acceso", search: { redirect: location.href } });
    if (!positiveInt.test(params.id)) return { status: "forbidden" as const };
    const reservationId = Number(params.id);

    const cached = getCachedReservationThread(reservationId, user.id);
    if (cached) {
      return {
        status: "ok" as const,
        reservationId,
        messages: cached.messages,
        meta: cached.meta,
        fromCache: true,
      };
    }

    const [messagesRes, meta] = await Promise.all([
      client.api.reservations[":id"].messages.$get(
        { param: { id: params.id } },
        { init: { signal: abortController.signal, cache: "no-store" } },
      ),
      loadMeta(reservationId, user.role, abortController.signal),
    ]);

    const status: number = messagesRes.status;
    if (status === 401) {
      setSessionUser(null);
      throw redirect({ to: "/acceso", search: { redirect: location.href } });
    }
    if (status === 400 || status === 403 || status === 404) {
      return { status: "forbidden" as const };
    }
    if (!messagesRes.ok) throw new Error("messages_unavailable");

    const messages = await messagesRes.json();
    setCachedReservationThread(reservationId, user.id, messages, meta);
    return { status: "ok" as const, reservationId, messages, meta, fromCache: false };
  },
  pendingComponent: ConversationLoading,
  errorComponent: ConversationError,
  component: ReservationConversation,
});

const BackLink = createLink(TextLink);
const PageButton = createLink(ButtonLink);

function ReservationConversation() {
  const user = useSessionUser();
  const data = Route.useLoaderData();
  const router = useRouter();
  const [messages, setMessages] = useState<ReservationMessage[]>(
    data.status === "ok" ? data.messages : [],
  );
  const [meta, setMeta] = useState<ReservationThreadMeta | undefined>(
    data.status === "ok" ? data.meta : undefined,
  );
  const [draft, setDraft] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  const reservationId = data.status === "ok" ? data.reservationId : null;
  const fromCache = data.status === "ok" ? data.fromCache : false;

  useEffect(() => {
    if (data.status === "ok") {
      setMessages(data.messages);
      setMeta(data.meta);
      setDraft("");
      setFieldError(undefined);
      setSendError(null);
    }
  }, [data]);

  // Refresco silencioso cuando llegamos desde la caché precargada para tener siempre lo último.
  const refresh = useCallback(async () => {
    if (reservationId === null || !user) return;
    try {
      const [res, latestMeta] = await Promise.all([
        client.api.reservations[":id"].messages.$get(
          { param: { id: String(reservationId) } },
          { init: { cache: "no-store" } },
        ),
        meta ? Promise.resolve(meta) : loadMeta(reservationId, user.role),
      ]);
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (!res.ok) return;
      const rows = await res.json();
      setMessages(rows);
      if (latestMeta) setMeta(latestMeta);
      setCachedReservationThread(reservationId, user.id, rows, latestMeta);
    } catch {
      // Mantenemos el historial ya visible si falla la actualización en segundo plano.
    }
  }, [meta, reservationId, router, user]);

  useEffect(() => {
    if (fromCache) void refresh();
  }, [fromCache, refresh]);

  useEffect(() => {
    const list = listRef.current;
    if (messages.length > 0 && list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  const backTo = user?.role === "provider" ? "/proveedor/solicitudes" : "/cuenta";
  const backLabel = user?.role === "provider" ? "Volver a solicitudes" : "Volver a mis reservas";

  if (!user)
    return (
      <ConversationPage backTo="/cuenta" backLabel="Volver a mis reservas">
        {null}
      </ConversationPage>
    );

  if (data.status === "forbidden") {
    return (
      <ConversationPage backTo={backTo} backLabel={backLabel}>
        <EmptyState
          icon={<User aria-hidden />}
          title="No puedes acceder a esta conversación"
          description="Solo el cliente titular de la reserva y el proveedor del anuncio pueden leer y escribir aquí."
          action={
            <PageButton to={backTo} variant="secondary">
              {backLabel}
            </PageButton>
          }
        />
      </ConversationPage>
    );
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reservationId === null) return;
    setSendError(null);
    const problem = validateMessageBody(draft);
    if (problem) {
      setFieldError(problem);
      return;
    }
    setFieldError(undefined);
    setSending(true);
    try {
      const res = await client.api.reservations[":id"].messages.$post({
        param: { id: String(reservationId) },
        json: { body: draft.trim() },
      });
      const status: number = res.status;
      if (status === 401) {
        setSessionUser(null);
        await router.invalidate();
        return;
      }
      if (status === 400) {
        setFieldError("Escribe un mensaje de entre 1 y 1.000 caracteres.");
        return;
      }
      if (status === 403 || status === 404) {
        setSendError("No tienes permiso para escribir en esta conversación.");
        return;
      }
      if (res.status === 201) {
        const created = await res.json();
        setDraft("");
        setMessages((current) => {
          const next = [...current, created];
          setCachedReservationThread(reservationId, user.id, next, meta);
          return next;
        });
        return;
      }
      setSendError(
        "Comprueba tu conexión e inténtalo de nuevo. No hemos borrado lo que has escrito.",
      );
    } catch {
      setSendError(
        "Comprueba tu conexión e inténtalo de nuevo. No hemos borrado lo que has escrito.",
      );
    } finally {
      setSending(false);
    }
  };

  const subtitleParts: string[] = [];
  if (meta) {
    subtitleParts.push(meta.experienceTitle);
    subtitleParts.push(formatReservationDate(meta.serviceAt));
    if (user.role === "provider" && meta.clientName) {
      subtitleParts.push(`Cliente: ${meta.clientName}`);
    }
  }

  return (
    <ConversationPage backTo={backTo} backLabel={backLabel}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Heading as="h1" variant="display-xl" className="break-words">
            Mensajes de la reserva
          </Heading>
          {subtitleParts.length > 0 && (
            <Text variant="body-sm" tone="muted" className="break-words">
              {subtitleParts.join(" · ")}
            </Text>
          )}
        </div>
        {meta && (
          // Una reserva anulada usa el mismo indicador que una rechazada.
          <StatusPill tone={meta.status === "cancelled" ? "rejected" : meta.status}>
            {reservationStatusLabel[meta.status]}
          </StatusPill>
        )}
      </div>

      {sendError && (
        <Notice tone="error" title="No se ha podido enviar el mensaje">
          {sendError}
        </Notice>
      )}

      <ConversationCard
        footer={
          <MessageComposer
            label="Mensaje"
            placeholder={
              user.role === "provider"
                ? "Escribe un mensaje al cliente…"
                : "Escribe un mensaje al proveedor…"
            }
            value={draft}
            onChange={(next) => {
              setDraft(next);
              setFieldError(undefined);
            }}
            onSubmit={submit}
            submitLabel="Enviar mensaje"
            sending={sending}
            error={fieldError}
            counter={`${draft.trim().length} / 1.000`}
          />
        }
      >
        {messages.length === 0 ? (
          <EmptyState
            icon={<MessageSquare aria-hidden />}
            title="Aún no hay mensajes"
            description="Escribe aquí para aclarar horarios, punto de encuentro o cualquier detalle del servicio."
          />
        ) : (
          <MessageList ref={listRef} aria-label="Conversación">
            {messages.map((message) => (
              <MessageItem
                key={message.id}
                sender={message.senderName}
                timestamp={
                  <time dateTime={message.createdAt}>
                    {formatReservationDate(message.createdAt)}
                  </time>
                }
                body={message.body}
                own={user.id === message.senderId}
              />
            ))}
          </MessageList>
        )}
      </ConversationCard>
    </ConversationPage>
  );
}

function ConversationLoading() {
  return (
    <ConversationPage backTo="/cuenta" backLabel="Volver a mis reservas">
      <div
        role="status"
        aria-busy="true"
        aria-label="Cargando conversación"
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-80" />
      </div>
    </ConversationPage>
  );
}

function ConversationError() {
  const router = useRouter();
  const user = useSessionUser();
  const backTo = user?.role === "provider" ? "/proveedor/solicitudes" : "/cuenta";
  const backLabel = user?.role === "provider" ? "Volver a solicitudes" : "Volver a mis reservas";

  return (
    <ConversationPage backTo={backTo} backLabel={backLabel}>
      <Notice
        tone="error"
        title="No se han podido cargar los mensajes"
        action={
          <Button variant="tertiary" size="sm" onClick={() => router.invalidate()}>
            Reintentar
          </Button>
        }
      >
        Comprueba tu conexión e inténtalo de nuevo.
      </Notice>
    </ConversationPage>
  );
}

function ConversationPage({
  backTo,
  backLabel,
  children,
}: {
  backTo: "/cuenta" | "/proveedor/solicitudes";
  backLabel: string;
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
          <Section className="mx-auto flex max-w-3xl flex-col gap-6">
            <BackLink to={backTo} className="inline-flex items-center gap-1 self-start">
              <ChevronLeft aria-hidden className="size-4" />
              {backLabel}
            </BackLink>
            {children}
          </Section>
        </Container>
      </main>
    </>
  );
}
