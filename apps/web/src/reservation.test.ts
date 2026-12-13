import { describe, expect, it } from "vitest";
import { canCancelReservation, isCancellationWindowClosed } from "./reservation";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-13T12:00:00.000Z");

describe("reservation cancellation window", () => {
  it("allows cancelling pending reservations at any time", () => {
    expect(
      canCancelReservation(
        { status: "pending", serviceAt: new Date(NOW + 2 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(true);
    expect(
      isCancellationWindowClosed(
        { status: "pending", serviceAt: new Date(NOW + 2 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(false);
  });

  it("allows cancelling confirmed reservations 24h or more before service", () => {
    expect(
      canCancelReservation(
        { status: "confirmed", serviceAt: new Date(NOW + 24 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(true);
    expect(
      canCancelReservation(
        { status: "confirmed", serviceAt: new Date(NOW + 72 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(true);
    expect(
      isCancellationWindowClosed(
        { status: "confirmed", serviceAt: new Date(NOW + 24 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(false);
  });

  it("closes cancellation for confirmed reservations within 24h or already past", () => {
    expect(
      canCancelReservation(
        { status: "confirmed", serviceAt: new Date(NOW + 12 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(false);
    expect(
      isCancellationWindowClosed(
        { status: "confirmed", serviceAt: new Date(NOW + 12 * HOUR).toISOString() },
        NOW,
      ),
    ).toBe(true);
    expect(
      isCancellationWindowClosed(
        { status: "confirmed", serviceAt: new Date(NOW - HOUR).toISOString() },
        NOW,
      ),
    ).toBe(true);
  });

  it("disallows cancelling rejected or already cancelled reservations", () => {
    const future = new Date(NOW + 48 * HOUR).toISOString();
    expect(canCancelReservation({ status: "rejected", serviceAt: future }, NOW)).toBe(false);
    expect(canCancelReservation({ status: "cancelled", serviceAt: future }, NOW)).toBe(false);
    expect(isCancellationWindowClosed({ status: "rejected", serviceAt: future }, NOW)).toBe(false);
    expect(isCancellationWindowClosed({ status: "cancelled", serviceAt: future }, NOW)).toBe(false);
  });
});
