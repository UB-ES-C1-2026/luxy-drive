import {
  BadgeCheck,
  Button,
  Heading,
  Notice,
  Skeleton,
  SurfaceCard,
  Text,
  TextInput,
} from "@luxydrive/ui";
import type { InferResponseType } from "hono/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api";

export type ProviderVerification = InferResponseType<
  typeof client.api.provider.verification.$get,
  200
>;

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; verification: ProviderVerification };

export function ProviderVerificationSection() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [showForm, setShowForm] = useState(false);
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [errors, setErrors] = useState<{ legalName?: string; taxId?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setState({ status: "loading" });
    try {
      const res = await client.api.provider.verification.$get(
        {},
        { init: { signal, cache: "no-store" } },
      );
      if (signal.aborted) return;
      if (!res.ok) throw new Error("verification_unavailable");
      const verification = await res.json();
      if (!signal.aborted) {
        setState({ status: "ready", verification });
        setLegalName(verification.legalName ?? "");
        setTaxId(verification.taxId ?? "");
      }
    } catch {
      if (!signal.aborted) setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, [load]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const nextErrors: { legalName?: string; taxId?: string } = {};
    if (!legalName.trim()) nextErrors.legalName = "Escribe la razón social de tu empresa.";
    else if (legalName.trim().length > 120) {
      nextErrors.legalName = "La razón social admite hasta 120 caracteres.";
    }
    if (!taxId.trim()) nextErrors.taxId = "Escribe el CIF o número fiscal.";
    else if (taxId.trim().length > 40) {
      nextErrors.taxId = "El CIF admite hasta 40 caracteres.";
    }
    if (nextErrors.legalName || nextErrors.taxId) {
      setErrors(nextErrors);
      return;
    }

    setSending(true);
    try {
      const res = await client.api.provider.verification.$post({
        json: { legalName: legalName.trim(), taxId: taxId.trim() },
      });
      if (res.status === 201) {
        const saved = await res.json();
        setState({ status: "ready", verification: saved });
        setShowForm(false);
        return;
      }
      if (res.status === 400) {
        const { error } = await res.json();
        if (error === "invalid_tax_id") {
          setErrors({ taxId: "Escribe un CIF válido de hasta 40 caracteres." });
          return;
        }
        setErrors({ legalName: "Escribe una razón social válida de hasta 120 caracteres." });
        return;
      }
      if (res.status === 409) {
        await load();
        setShowForm(false);
        return;
      }
      setSubmitError("Comprueba tu conexión e inténtalo de nuevo.");
    } catch {
      setSubmitError("Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-labelledby="provider-verification"
      className="flex min-w-0 max-w-xl flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <Heading as="h2" id="provider-verification" variant="display-sm">
          Verificación de proveedor
        </Heading>
        <Text variant="body-sm" tone="muted">
          Los proveedores aprobados muestran el distintivo «Proveedor verificado» en sus
          experiencias y en su perfil público.
        </Text>
      </div>

      {state.status === "loading" && (
        <div role="status" aria-label="Cargando estado de verificación">
          <Skeleton className="h-20" />
        </div>
      )}

      {state.status === "error" && (
        <Notice
          tone="error"
          title="No se ha podido cargar el estado de verificación"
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
        <div className="flex min-w-0 flex-col gap-4">
          {state.verification.status === "pending" && (
            <Notice title="Verificación pendiente de revisión">
              Hemos recibido tu solicitud para «{state.verification.legalName}» (CIF{" "}
              {state.verification.taxId}). Un administrador la revisará pronto.
            </Notice>
          )}

          {state.verification.status === "verified" && (
            <Notice icon={<BadgeCheck />} title="Proveedor verificado">
              Tu empresa está verificada. El distintivo «Proveedor verificado» ya aparece en tus
              experiencias y en tu perfil público.
            </Notice>
          )}

          {state.verification.status === "rejected" && (
            <Notice tone="error" title="Solicitud de verificación rechazada">
              {state.verification.reason ? (
                <Text variant="body-sm" className="break-words">
                  Motivo: {state.verification.reason}
                </Text>
              ) : (
                "Tu solicitud ha sido rechazada. Puedes corregir los datos y volver a enviarla."
              )}
            </Notice>
          )}

          {(state.verification.status === "unverified" ||
            state.verification.status === "rejected") &&
            (!showForm ? (
              <div>
                <Button
                  variant={state.verification.status === "rejected" ? "secondary" : "primary"}
                  onClick={() => {
                    setErrors({});
                    setSubmitError(null);
                    setShowForm(true);
                  }}
                >
                  Solicitar verificación
                </Button>
              </div>
            ) : (
              <SurfaceCard>
                <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
                  <Text variant="body-sm" tone="muted">
                    Usa datos ficticios de demostración; no subas documentos reales.
                  </Text>
                  {submitError && (
                    <Notice tone="error" title="No se ha podido enviar la solicitud">
                      {submitError}
                    </Notice>
                  )}
                  <TextInput
                    label="Razón social"
                    placeholder="Por ejemplo, Náutica Demo S.L."
                    value={legalName}
                    onChange={(event) => {
                      setLegalName(event.target.value);
                      setErrors((current) => ({ ...current, legalName: undefined }));
                    }}
                    error={errors.legalName}
                    required
                  />
                  <TextInput
                    label="CIF"
                    placeholder="Por ejemplo, B00000000"
                    value={taxId}
                    onChange={(event) => {
                      setTaxId(event.target.value);
                      setErrors((current) => ({ ...current, taxId: undefined }));
                    }}
                    error={errors.taxId}
                    required
                  />
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" disabled={sending}>
                      {sending ? "Enviando…" : "Enviar solicitud"}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setShowForm(false)}
                      disabled={sending}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              </SurfaceCard>
            ))}
        </div>
      )}
    </section>
  );
}
