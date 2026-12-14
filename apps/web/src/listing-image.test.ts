import { describe, expect, it } from "vitest";
import { isSafeImageUrl, listingImage } from "./listing-image";

describe("listingImage", () => {
  it("uses the category photo when the listing has none", () => {
    expect(listingImage({ category: "yacht", title: "Velero", imageUrl: null })).toEqual({
      src: "/images/yacht.jpg",
      alt: "Yate: Velero",
    });
  });

  it("uses the listing photo and keeps the category photo as fallback", () => {
    expect(
      listingImage({
        category: "jet",
        title: "Madrid → Palma",
        imageUrl: "https://img.example.com/a.jpg",
      }),
    ).toEqual({
      src: "https://img.example.com/a.jpg",
      alt: "Jet privado: Madrid → Palma",
      fallbackSrc: "/images/jet.jpg",
    });
  });
});

describe("isSafeImageUrl", () => {
  it.each(["https://images.example.com/velero.jpg", "/images/yacht.jpg", "/images/a/b-1.png"])(
    "accepts %s",
    (value) => expect(isSafeImageUrl(value)).toBe(true),
  );

  it.each([
    "http://images.example.com/a.jpg",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "//images.example.com/a.jpg",
    "https:///a.jpg",
    "https://user:pass@example.com/a.jpg",
    "https://example.com/a b.jpg",
    "/images/../secret",
    "/otra/a.jpg",
    "",
    `https://example.com/${"a".repeat(2048)}`,
  ])("rejects %s", (value) => expect(isSafeImageUrl(value)).toBe(false));
});
