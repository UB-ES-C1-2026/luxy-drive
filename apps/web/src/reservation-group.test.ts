import { describe, expect, it } from "vitest";
import {
  inviteErrorMessage,
  organizerShareLabel,
  participantsLabel,
  remainingSlotsLabel,
} from "./reservation-group";

describe("reservation-group helpers", () => {
  it("formats participant counts in Spanish", () => {
    expect(participantsLabel(1)).toBe("1 participante");
    expect(participantsLabel(3)).toBe("3 participantes");
  });

  it("formats remaining invitation slots", () => {
    expect(remainingSlotsLabel(0)).toBe("Sin plazas libres para invitar");
    expect(remainingSlotsLabel(1)).toBe("1 plaza libre para invitar");
    expect(remainingSlotsLabel(2)).toBe("2 plazas libres para invitar");
  });

  it("maps API error codes to clear Spanish messages", () => {
    expect(inviteErrorMessage("capacity_exceeded")).toContain("No quedan plazas en tu grupo");
    expect(inviteErrorMessage("already_invited")).toContain("Ya has invitado a esta persona");
    expect(inviteErrorMessage("invalid_email")).toContain("correo válido");
  });
});

describe("organizerShareLabel", () => {
  it("dice cuánto paga quien organiza si el reparto no sale exacto", () => {
    expect(organizerShareLabel(333.33, 333.34)?.replace(/\s/g, " ")).toBe(
      "Tu parte: 333,34 €, para que la suma sea exactamente el total.",
    );
  });

  it("no dice nada si todas las personas pagan lo mismo", () => {
    expect(organizerShareLabel(400, 400)).toBeNull();
  });
});
