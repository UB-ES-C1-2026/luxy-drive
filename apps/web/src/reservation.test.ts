import { describe, expect, it } from "vitest";
import {
  canCancelReservation,
  isCancellationWindowClosed,
  isReservationSummary,
} from "./reservation";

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

const base = {
  id: 1,
  experienceTitle: "Velero",
  serviceAt: "2026-12-19T17:00:00.000Z",
  status: "confirmed",
  price: 900,
  payment: null,
  review: null,
};

describe("isReservationSummary", () => {
  it("accepts an unpaid reservation", () => {
    expect(isReservationSummary(base)).toBe(true);
  });

  it("accepts a paid reservation with its receipt", () => {
    const payment = {
      reference: "LD-7KQ2M9XH4P",
      method: "test_card",
      paidAt: "2026-12-13T14:05:00.000Z",
    };
    expect(isReservationSummary({ ...base, payment })).toBe(true);
  });

  it("rejects a receipt without a valid date or a missing price", () => {
    const payment = { reference: "LD-1", method: "test_card", paidAt: "ayer" };
    expect(isReservationSummary({ ...base, payment })).toBe(false);
    expect(isReservationSummary({ ...base, price: undefined })).toBe(false);
  });
});
