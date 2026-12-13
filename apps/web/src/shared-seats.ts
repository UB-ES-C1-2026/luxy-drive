export function seatsLeftLabel(count: number): string {
  return count === 1 ? "1 plaza libre" : `${count} plazas libres`;
}

export function sharedSeatsTotal(pricePerSeat: number, seats: number): number {
  return (Math.round(pricePerSeat * 100) * seats) / 100;
}

export type SeatValidation = { ok: true; seats: number } | { ok: false; error: string };

export function parseSeatCount(raw: string, availableSeats: number): SeatValidation {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `Escribe un número entero de plazas entre 1 y ${availableSeats}.`,
    };
  }
  const seats = Number(trimmed);
  if (!Number.isSafeInteger(seats) || seats < 1) {
    return { ok: false, error: "Elige al menos 1 plaza." };
  }
  if (seats > availableSeats) {
    return {
      ok: false,
      error: `Solo quedan ${seatsLeftLabel(availableSeats)}.`,
    };
  }
  return { ok: true, seats };
}
