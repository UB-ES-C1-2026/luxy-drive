import { BadgeCheck, Button, Heading, Notice, Skeleton, Text, TextInput } from "@luxydrive/ui";
import type { InferResponseType } from "hono/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";
import {
  type IdentityErrors,
  type IdentityField,
  type IdentityValues,
  identityErrorFromApi,
  todayIso,
  validateIdentity,
} from "./client-verification";
import { formatReservationDate } from "./reservation";
import { setSessionUser } from "./session";

type Verification = InferResponseType<typeof client.api.client.verification.$get, 200>;

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; verification: Verification };

const empty: IdentityValues = { fullName: "", documentNumber: "", birthDate: "" };
const connection = "Comprueba tu conexión e inténtalo de nuevo.";

/** Verificación de identidad del cliente (US-031), en /cuenta. */
export function IdentityVerification() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [values, setValues] = useState<IdentityValues>(empty);
  const [errors, setErrors] = useState<IdentityErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setState({ status: "loading" });
    try {
      const res = await client.api.client.verification.$get({}, { init: { cache: "no-store" } });
      if (request !== latest.current) return;
      const status: number = res.status;
      if (status === 401) return setSessionUser(null);
      if (res.status !== 200) return setState({ status: "error" });
      setState({ status: "ready", verification: await res.json() });
    } catch {
      if (request === latest.current) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = (field: IdentityField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const found = validateIdentity(values);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    setSending(true);
    try {
      const res = await client.api.client.verification.$post({
        json: {
          fullName: values.fullName.trim(),
          documentNumber: values.documentNumber.trim().toUpperCase(),
          birthDate: values.birthDate,
        },
      });
      const status: number = res.status;
      if (status === 401) return setSessionUser(null);
      if (res.status === 201) {
        setState({ status: "ready", verification: await res.json() });
        setValues(empty);
        return;
      }
      if (res.status === 400) {
        const { error } = await res.json();
        const fieldError = identityErrorFromApi(error);
        if (fieldError) setErrors(fieldError);
        else setSubmitError("Revisa los datos e inténtalo de nuevo.");
        return;
      }
      // Ya había una solicitud pendiente o verificada: se muestra el estado real.
      if (res.status === 409) {
        await load();
        return;
      }
      setSubmitError(connection);
    } catch {
      setSubmitError(connection);
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-labelledby="identity-verification" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Heading as="h2" id="identity-verification" variant="display-sm">
          Verificación de identidad
        </Heading>
        <Text variant="body-sm" tone="muted">
          Los proveedores verán en tus solicitudes que tu identidad está verificada.
        </Text>
      </div>

      {state.status === "loading" && (
        <div role="status" aria-label="Cargando verificación de identidad">
          <Skeleton className="h-20" />
        </div>
      )}

      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se ha podido cargar tu verificación"
          action={
            <Button variant="tertiary" size="sm" onClick={load}>
              Reintentar
            </Button>
          }
        >
          {connection}
        </Notice>
      )}

      {state.status === "ready" && state.verification.status === "pending" && (
        <Notice title="Verificación pendiente de revisión">
          Hemos recibido tu solicitud
          {state.verification.submittedAt
            ? ` el ${formatReservationDate(state.verification.submittedAt)}`
            : ""}
          . Un administrador la revisará pronto.
        </Notice>
      )}

      {state.status === "ready" && state.verification.status === "verified" && (
        <Notice icon={<BadgeCheck />} title="Identidad verificada">
          Los proveedores ven que tu identidad está verificada en tus solicitudes de reserva.
        </Notice>
      )}

      {state.status === "ready" && state.verification.status === "rejected" && (
        <Notice tone="error" title="Verificación rechazada">
          <Text variant="body-sm" className="break-words">
            {state.verification.reason
              ? `Motivo: ${state.verification.reason}`
              : "Revisa tus datos y vuelve a enviarla."}
          </Text>
        </Notice>
      )}

      {state.status === "ready" &&
        (state.verification.status === "unverified" ||
          state.verification.status === "rejected") && (
          <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
            <Text variant="body-sm" tone="muted">
              Usa datos ficticios de demostración; no subas documentos reales.
            </Text>
            {submitError && (
              <Notice tone="error" title="No se ha podido enviar la verificación">
                {submitError}
              </Notice>
            )}
            <TextInput
              label="Nombre completo"
              autoComplete="name"
              placeholder="Por ejemplo, Laura Martín Pérez"
              value={values.fullName}
              onChange={(event) => change("fullName", event.target.value)}
              error={errors.fullName}
              maxLength={120}
              required
            />
            <TextInput
              label="Número de documento"
              placeholder="Por ejemplo, 00000000T"
              hint="De 5 a 20 letras, números o guiones."
              value={values.documentNumber}
              onChange={(event) => change("documentNumber", event.target.value)}
              error={errors.documentNumber}
              maxLength={20}
              autoCapitalize="characters"
              required
            />
            <TextInput
              label="Fecha de nacimiento"
              type="date"
              min="1900-01-01"
              max={todayIso()}
              value={values.birthDate}
              onChange={(event) => change("birthDate", event.target.value)}
              error={errors.birthDate}
              required
            />
            <div>
              <Button type="submit" disabled={sending}>
                {sending
                  ? "Enviando…"
                  : state.verification.status === "rejected"
                    ? "Reenviar verificación"
                    : "Enviar verificación"}
              </Button>
            </div>
          </form>
        )}
    </section>
  );
}
