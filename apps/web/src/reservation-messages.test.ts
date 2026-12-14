import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_LENGTH, validateMessageBody } from "./reservation-messages";

describe("validateMessageBody", () => {
  it("rejects empty and whitespace-only messages", () => {
    expect(validateMessageBody("")).toContain("Escribe un mensaje antes de enviarlo");
    expect(validateMessageBody("   \n\t  ")).toContain("Escribe un mensaje antes de enviarlo");
  });

  it("accepts messages up to 1000 characters", () => {
    expect(validateMessageBody("Hola")).toBeNull();
    expect(validateMessageBody("a".repeat(MAX_MESSAGE_LENGTH))).toBeNull();
    expect(validateMessageBody(`  ${"a".repeat(MAX_MESSAGE_LENGTH)}  `)).toBeNull();
  });

  it("rejects messages longer than 1000 characters", () => {
    expect(validateMessageBody("a".repeat(MAX_MESSAGE_LENGTH + 1))).toContain("1.000");
  });
});
