import type { ListingCategory, ListingImage } from "@luxydrive/ui";

const categoryLabel: Record<ListingCategory, string> = {
  jet: "Jet privado",
  yacht: "Yate",
  camper: "Autocaravana",
};

/** Foto por defecto de una categoría, en `apps/web/public/images/`. */
export function categoryImage(category: ListingCategory) {
  return `/images/${category}.jpg`;
}

/**
 * Foto que se ve de un anuncio (US-015): la suya si la tiene y, si no la tiene o no carga,
 * la de su categoría.
 */
export function listingImage(listing: {
  category: ListingCategory;
  title: string;
  imageUrl: string | null;
}): ListingImage {
  const fallbackSrc = categoryImage(listing.category);
  const alt = `${categoryLabel[listing.category]}: ${listing.title}`;
  if (!listing.imageUrl) return { src: fallbackSrc, alt };
  return { src: listing.imageUrl, alt, fallbackSrc };
}

// Mismas reglas que apps/api/src/schemas/draft.ts: la dirección acaba en <img src>.
const localImage = /^\/images\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Una dirección que la API aceptará: https:// con dominio y sin credenciales, o /images/…. */
export function isSafeImageUrl(value: string) {
  if (value.length > 2048) return false;
  if (localImage.test(value)) return true;
  if (!/^https:\/\/[^/\\]/.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "" && !url.username && !url.password;
  } catch {
    return false;
  }
}
