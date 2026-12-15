import { describe, expect, it } from "vitest";
import { validateModerationReason, validateReportReason } from "./listing-reports";

describe("validateReportReason", () => {
  it("accepts a reason of 10 to 500 characters", () => {
    expect(validateReportReason("  Parece un anuncio falso  ")).toBeUndefined();
    expect(validateReportReason("a".repeat(500))).toBeUndefined();
  });

  it("asks for a reason when it is empty", () => {
    expect(validateReportReason("   ")).toBe("Escribe por qué denuncias este anuncio.");
  });

  it("rejects a reason that is too short or too long", () => {
    expect(validateReportReason("Es falso")).toBe("Explica el motivo con al menos 10 caracteres.");
    expect(validateReportReason("a".repeat(501))).toBe("El motivo admite hasta 500 caracteres.");
  });
});

describe("validateModerationReason", () => {
  it("requires a reason to hide a listing", () => {
    expect(validateModerationReason("  ")).toBe("Indica el motivo de la moderación.");
    expect(validateModerationReason("Fraude")).toBeUndefined();
    expect(validateModerationReason("a".repeat(501))).toBe(
      "El motivo admite hasta 500 caracteres.",
    );
  });
});
