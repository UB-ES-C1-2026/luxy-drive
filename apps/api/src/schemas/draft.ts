import { z } from "zod";
import { isMadridLocalDateTime } from "../madrid-time";

// The page renders this address in <img src>, so only two safe forms are kept (US-015):
// an absolute https:// address without credentials, or one of our own /images/ files.
const LOCAL_IMAGE = /^\/images\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

function isSafeImageUrl(value: string) {
  if (LOCAL_IMAGE.test(value)) return true;
  // The URL parser would read "https:///photo.jpg" as host "photo.jpg": a host has to
  // follow https:// right away.
  if (!/^https:\/\/[^/\\]/.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "" && !url.username && !url.password;
  } catch {
    return false;
  }
}

// null removes the listing's own photo and brings back the default of its category.
const imageUrl = z.string().trim().max(2048).refine(isSafeImageUrl).nullable();

// A draft can be incomplete: only the title is required (US-009).
export const draftBody = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  category: z.enum(["jet", "yacht", "camper"]).optional(),
  vehicle: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  capacity: z.number().int().positive().max(500).optional(),
  // EUR for the whole experience, at most two decimals (US-011).
  price: z
    .number()
    .min(0)
    .max(10_000_000)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6)
    .optional(),
  // Madrid wall-clock time as sent by an <input type="datetime-local">: 2026-11-10T18:00.
  serviceAt: z.string().refine(isMadridLocalDateTime).optional(),
  bookingMode: z.enum(["private", "shared"]).optional(),
  imageUrl: imageUrl.optional(),
});

export const draftChanges = draftBody.partial();

const codes = {
  title: "invalid_title",
  description: "invalid_description",
  category: "invalid_category",
  vehicle: "invalid_vehicle",
  location: "invalid_location",
  capacity: "invalid_capacity",
  price: "invalid_price",
  serviceAt: "invalid_service_at",
  bookingMode: "invalid_booking_mode",
  imageUrl: "invalid_image_url",
} as const;

const fields = Object.keys(codes) as (keyof typeof codes)[];

export function draftError(error: z.core.$ZodError) {
  const field = fields.find((f) => error.issues.some((issue) => issue.path[0] === f));
  return field ? codes[field] : ("invalid_body" as const);
}
