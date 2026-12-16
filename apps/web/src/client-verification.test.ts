import { describe, expect, it } from "vitest";
import {
  formatBirthDate,
  identityErrorFromApi,
  identityMessages,
  todayIso,
  validateIdentity,
} from "./client-verification";

const now = new Date("2026-12-15T10:00:00.000Z");
const valid = { fullName: "Laura Martín", documentNumber: "00000000t", birthDate: "1990-03-12" };

describe("validateIdentity", () => {
  it("accepts fictitious data like the API does", () => {
    expect(validateIdentity(valid, now)).toEqual({});
  });

  it("asks for every empty field", () => {
    expect(validateIdentity({ fullName: " ", documentNumber: "", birthDate: "" }, now)).toEqual({
      fullName: identityMessages.fullNameEmpty,
      documentNumber: identityMessages.documentEmpty,
      birthDate: identityMessages.birthDateEmpty,
    });
  });

  it("rejects a name that is too short", () => {
    expect(validateIdentity({ ...valid, fullName: "Al" }, now).fullName).toBe(
      identityMessages.fullNameLength,
    );
  });

  it("rejects a document with symbols or the wrong length", () => {
    expect(validateIdentity({ ...valid, documentNumber: "12 34" }, now).documentNumber).toBe(
      identityMessages.documentInvalid,
    );
    expect(validateIdentity({ ...valid, documentNumber: "1234" }, now).documentNumber).toBe(
      identityMessages.documentInvalid,
    );
  });

  it("rejects future, impossible and very old birth dates", () => {
    for (const birthDate of ["2026-12-20", "2000-02-30", "1899-12-31"]) {
      expect(validateIdentity({ ...valid, birthDate }, now).birthDate).toBe(
        identityMessages.birthDateInvalid,
      );
    }
  });
});

describe("identityErrorFromApi", () => {
  it("maps each API code to its field", () => {
    expect(identityErrorFromApi("invalid_document_number")).toEqual({
      documentNumber: identityMessages.documentInvalid,
    });
    expect(identityErrorFromApi("invalid_birth_date")).toEqual({
      birthDate: identityMessages.birthDateInvalid,
    });
    expect(identityErrorFromApi("invalid_body")).toBeNull();
  });
});

describe("dates", () => {
  it("formats a birth date without shifting the day", () => {
    expect(formatBirthDate("1990-03-12")).toBe("12 mar 1990");
  });

  it("gives today's date for the date field limit", () => {
    expect(todayIso(new Date(2026, 11, 5))).toBe("2026-12-05");
  });
});
