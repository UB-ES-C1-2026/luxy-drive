import {
  Button,
  CreditCard,
  Dialog,
  formatPriceCents,
  Landmark,
  Notice,
  RadioCards,
  Text,
} from "@luxydrive/ui";
import { useState } from "react";
import { client } from "./api";
import type { ReservationSummary } from "./reservation";

type PaymentMethod = "test_card" | "test_transfer";

const methods = [
  {
    value: "test_card",
    label: "Tarjeta de prueba",
    description: "Una tarjeta ficticia: no se pide ningún dato.",
    icon: <CreditCard aria-hidden />,
  },
  {
    value: "test_transfer",
    label: "Transferencia de prueba",
    description: "Una transferencia ficticia que se da por recibida al momento.",
    icon: <Landmark aria-hidden />,
  },
] satisfies { value: PaymentMethod; label: string; description: string; icon: unknown }[];

type Problem = { title: string; body: string };

const payFailed: Problem = {
  title: "No se ha podido pagar la reserva",
  body: "Comprueba tu conexión e inténtalo de nuevo. No se ha cobrado nada.",
};

/**
 * "Pagar reserva" de una reserva confirmada sin pagar (US-021). El pago es simulado: no hay
 * pasarela ni se piden datos de pago. `onDone` recarga la lista, también si ya estaba pagada
 * o ha cambiado de estado mientras tanto.
 */
export function PayReservation({
  reservation,
  onDone,
}: {
  reservation: ReservationSummary;
  onDone: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("test_card");
  const [paying, setPaying] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const close = () => {
    if (paying) return;
    setOpen(false);
    setProblem(null);
  };

  const pay = async () => {
    setProblem(null);
    setPaying(true);
    try {
      const res = await client.api.reservations[":id"].pay.$post({
        param: { id: String(reservation.id) },
        json: { method, amount: reservation.price },
      });
      const status: number = res.status;
      // 409: ya estaba pagada o ya no está confirmada. La lista enseña su estado actual.
      if (res.ok || status === 409 || status === 401) {
        setOpen(false);
        return await onDone();
      }
      if (status === 400) {
        const body = await res.json();
        if ("error" in body && body.error === "amount_mismatch") {
          return setProblem({
            title: "El importe de la reserva ha cambiado",
            body: "No se ha cobrado nada. Cierra esta ventana y vuelve a abrir el pago para ver el importe actual.",
          });
        }
      }
      setProblem(payFailed);
    } catch {
      setProblem(payFailed);
    } finally {
      setPaying(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Pagar reserva
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Pagar reserva"
        footer={
          <>
            <Button variant="tertiary" onClick={close} disabled={paying}>
              Cancelar
            </Button>
            <Button onClick={pay} disabled={paying}>
              {paying ? "Pagando…" : "Confirmar pago"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <Notice title="Entorno de pruebas">
            Es un pago simulado: no se cobra dinero real ni se piden datos de tu tarjeta.
          </Notice>
          <div className="flex flex-col gap-1">
            <Text className="break-words">{reservation.experienceTitle}</Text>
            <Text>
              Importe: <strong>{formatPriceCents(reservation.price)}</strong>, experiencia completa
            </Text>
          </div>
          <RadioCards
            label="Método de pago"
            options={methods}
            value={method}
            onChange={(value) => setMethod(value === "test_transfer" ? value : "test_card")}
            disabled={paying}
          />
          {problem && (
            <Notice tone="error" title={problem.title}>
              {problem.body}
            </Notice>
          )}
        </div>
      </Dialog>
    </>
  );
}
