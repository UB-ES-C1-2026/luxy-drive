import { describe, expect, it } from "vitest";
import { isReservationSummary } from "./reservation";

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
