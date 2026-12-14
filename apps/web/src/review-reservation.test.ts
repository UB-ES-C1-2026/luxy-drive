import { describe, expect, it } from "vitest";
import { canReview, type ReservationSummary } from "./reservation";
import { validateReview } from "./review-reservation";

const reservation: ReservationSummary = {
  id: 1,
  experienceTitle: "Velero",
  serviceAt: "2026-12-10T10:00:00.000Z",
  status: "confirmed",
  price: 900,
  payment: null,
  review: null,
};
const now = Date.parse("2026-12-13T10:00:00.000Z");

describe("canReview", () => {
  it("allows a confirmed reservation whose service has passed", () => {
    expect(canReview(reservation, now)).toBe(true);
  });

  it("refuses future, pending or already reviewed reservations", () => {
    expect(canReview({ ...reservation, serviceAt: "2026-12-20T10:00:00.000Z" }, now)).toBe(false);
    expect(canReview({ ...reservation, status: "pending" }, now)).toBe(false);
    const review = { rating: 5, comment: "Genial", createdAt: "2026-12-11T10:00:00.000Z" };
    expect(canReview({ ...reservation, review }, now)).toBe(false);
  });
});

describe("validateReview", () => {
  it("accepts 1 to 5 stars and a comment of up to 500 characters", () => {
    expect(validateReview(5, "a".repeat(500))).toEqual({});
  });

  it("asks for stars and for a comment that is not blank or too long", () => {
    expect(validateReview(0, "Bien").rating).toMatch(/estrellas/);
    expect(validateReview(4, "   ").comment).toMatch(/^Escribe/);
    expect(validateReview(4, "a".repeat(501)).comment).toMatch(/500/);
  });
});
