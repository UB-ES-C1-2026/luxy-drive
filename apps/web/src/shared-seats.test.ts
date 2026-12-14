import { describe, expect, it } from "vitest";
import { parseSeatCount, seatsLeftLabel, sharedSeatsTotal } from "./shared-seats";

describe("shared-seats", () => {
  it("formats singular and plural available seats", () => {
    expect(seatsLeftLabel(1)).toBe("1 plaza libre");
    expect(seatsLeftLabel(3)).toBe("3 plazas libres");
  });

  it("computes proportional totals without floating point drift", () => {
    expect(sharedSeatsTotal(333.34, 2)).toBe(666.68);
    expect(sharedSeatsTotal(250, 3)).toBe(750);
  });

  it("validates seat selection against available seats", () => {
    expect(parseSeatCount("1", 4)).toEqual({ ok: true, seats: 1 });
    expect(parseSeatCount("4", 4)).toEqual({ ok: true, seats: 4 });
    expect(parseSeatCount("0", 4)).toEqual({ ok: false, error: "Elige al menos 1 plaza." });
    expect(parseSeatCount("5", 4)).toEqual({ ok: false, error: "Solo quedan 4 plazas libres." });
    expect(parseSeatCount("1.5", 4).ok).toBe(false);
    expect(parseSeatCount("", 4).ok).toBe(false);
  });
});
