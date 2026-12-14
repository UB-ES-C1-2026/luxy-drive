import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

// US-015.b: a listing's own photo, saved by its provider and shown by the catalog, the
// offers and the detail.
const base = "https://example.com/api";
const origin = "https://example.com";
let cookie: string;

const photo = "https://images.example.com/yates/velero-palma.jpg";

const complete = {
  title: "Velero en Palma",
  description: "Salida de tarde con patrón",
  category: "yacht",
  vehicle: "Velero de 12 m",
  location: "Palma",
  capacity: 6,
  price: 900,
  serviceAt: "2030-06-15T18:30",
};

function send(method: string, path: string, body?: unknown, as = cookie) {
  return SELF.fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", origin, cookie: as },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function signup(email: string) {
  const response = await SELF.fetch(`${base}/auth/signup/provider`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name: "Demo", email, password: "secret123" }),
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function published(fields: Record<string, unknown> = {}) {
  const created = await send("POST", "/provider/experiences", { ...complete, ...fields });
  const { id } = (await created.json()) as { id: number };
  await send("POST", `/provider/experiences/${id}/publish`);
  return id;
}

async function publicImages(id: number) {
  const catalog = (await (await SELF.fetch(`${base}/experiences`)).json()) as {
    id: number;
    imageUrl: string | null;
  }[];
  const detail = (await (await SELF.fetch(`${base}/experiences/${id}`)).json()) as {
    imageUrl: string | null;
  };
  return { catalog: catalog.find((row) => row.id === id)?.imageUrl, detail: detail.imageUrl };
}

async function storedImage(id: number) {
  const row = await env.DB.prepare("SELECT image_url FROM experiences WHERE id = ?")
    .bind(id)
    .first<{ image_url: string | null }>();
  return row?.image_url;
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  cookie = await signup("a@example.com");
});

it("shows the photo given when creating a listing in the catalog and the detail", async () => {
  const created = await send("POST", "/provider/experiences", { ...complete, imageUrl: photo });
  expect(created.status).toBe(201);
  const { id, imageUrl } = (await created.json()) as { id: number; imageUrl: string };
  expect(imageUrl).toBe(photo);

  await send("POST", `/provider/experiences/${id}/publish`);
  expect(await publicImages(id)).toEqual({ catalog: photo, detail: photo });
});

it("shows the photo of a listing in the offers", async () => {
  const id = await published({ imageUrl: photo });
  await send("POST", `/provider/experiences/${id}/offer`, {
    type: "last_minute",
    price: 650,
    until: "2030-06-14T20:00",
  });
  const offers = await SELF.fetch(`${base}/offers`);
  expect(await offers.json()).toEqual([expect.objectContaining({ id, imageUrl: photo })]);
});

it("returns null when a listing has no photo of its own", async () => {
  const id = await published();
  expect(await publicImages(id)).toEqual({ catalog: null, detail: null });
  const own = await send("GET", `/provider/experiences/${id}`);
  expect(await own.json()).toEqual(expect.objectContaining({ imageUrl: null }));
});

it("changes, keeps and removes the photo of a published listing", async () => {
  const id = await published({ imageUrl: photo });

  const changed = await send("PATCH", `/provider/experiences/${id}`, {
    imageUrl: "/images/yacht.jpg",
  });
  expect(changed.status).toBe(200);
  expect(await publicImages(id)).toEqual({
    catalog: "/images/yacht.jpg",
    detail: "/images/yacht.jpg",
  });

  // A change that does not mention the photo leaves it as it was.
  await send("PATCH", `/provider/experiences/${id}`, { title: "Velero en la bahía" });
  expect(await storedImage(id)).toBe("/images/yacht.jpg");

  const removed = await send("PATCH", `/provider/experiences/${id}`, { imageUrl: null });
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual(expect.objectContaining({ imageUrl: null }));
  expect(await publicImages(id)).toEqual({ catalog: null, detail: null });
});

it("trims the spaces around a photo address", async () => {
  const created = await send("POST", "/provider/experiences", {
    title: "Borrador",
    imageUrl: `  ${photo}  `,
  });
  expect(await created.json()).toEqual(expect.objectContaining({ imageUrl: photo }));
});

it.each([
  ["plain http", "http://images.example.com/velero.jpg"],
  ["javascript", "javascript:alert(1)"],
  ["data", "data:image/png;base64,iVBORw0KGgo="],
  ["protocol-relative", "//images.example.com/velero.jpg"],
  ["https with credentials", "https://user:secret@images.example.com/velero.jpg"],
  ["https without host", "https:///velero.jpg"],
  ["spaces inside", "https://images.example.com/mi velero.jpg"],
  ["another local folder", "/uploads/velero.jpg"],
  ["path traversal", "/images/../index.html"],
  ["empty", ""],
  ["too long", `https://images.example.com/${"a".repeat(2048)}.jpg`],
  ["not a text", 42],
])("refuses a photo address that is not safe (%s)", async (_case, imageUrl) => {
  const created = await send("POST", "/provider/experiences", { ...complete, imageUrl });
  expect(created.status).toBe(400);
  expect(await created.json()).toEqual({ error: "invalid_image_url" });

  const id = await published({ imageUrl: photo });
  const edited = await send("PATCH", `/provider/experiences/${id}`, { imageUrl });
  expect(edited.status).toBe(400);
  expect(await edited.json()).toEqual({ error: "invalid_image_url" });
  expect(await storedImage(id)).toBe(photo);
});

it("does not let another provider change the photo of a listing", async () => {
  const id = await published({ imageUrl: photo });
  const other = await signup("b@example.com");
  const response = await send(
    "PATCH",
    `/provider/experiences/${id}`,
    { imageUrl: "/images/jet.jpg" },
    other,
  );
  expect(response.status).toBe(403);
  expect(await storedImage(id)).toBe(photo);
});
