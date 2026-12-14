import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ client: {} }));

const { notificationStatusLabel } = await import("./notifications");

describe("notifications", () => {
  it("labels the new reservation status like Mis reservas", () => {
    expect(notificationStatusLabel.confirmed).toBe("Confirmada");
    expect(notificationStatusLabel.rejected).toBe("Rechazada");
  });
});
