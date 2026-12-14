import { describe, expect, it } from "vitest";
import { inviteErrorMessage, participantsLabel, remainingSlotsLabel } from "./reservation-group";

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
