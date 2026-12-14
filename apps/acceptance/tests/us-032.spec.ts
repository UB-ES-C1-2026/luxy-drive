import { expect, test } from "../support/actors";

// US-032 · Ver el precio total y por persona — https://trello.com/c/tNQUvynL

/** "1.000,50 €" → 100050 céntimos. */
function cents(text: string) {
  return Math.round(Number(text.replace(/[^\d,]/g, "").replace(",", ".")) * 100);
}

test("US-032 · C1 · En el detalle se ven el precio total y el precio por persona", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({ price: 1000, capacity: 4 });

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);

  const price = page.getByRole("region", { name: "Precio" });
  await expect(price).toContainText(/1\.000\s€ experiencia completa/);
  await expect(price).toContainText(/250,00\s€ por persona \(4 personas\)/);
});

// 1.000 € entre 3 personas no sale exacto: la suma de lo que paga cada una tiene que dar
// el total igualmente.
test("US-032 · C2 · La suma de lo que paga cada persona coincide con el precio total", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({ price: 1000, capacity: 3 });

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  const price = page.getByRole("region", { name: "Precio" });
  await expect(price).toContainText("por persona (3 personas)");
  const text = (await price.textContent()) ?? "";

  const amount = String.raw`(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)\s€`;
  const total = text.match(new RegExp(`${amount} experiencia completa`));
  const each = text.match(new RegExp(`${amount} por persona \\((\\d+) personas\\)`));
  const rest = text.match(new RegExp(`(\\d+) personas? pagan? ${amount}`));
  expect(total, "precio total").not.toBeNull();
  expect(each, "precio por persona").not.toBeNull();

  const people = Number(each?.[2]);
  const cheaper = rest ? Number(rest[1]) : 0;
  const sum =
    (people - cheaper) * cents(each?.[1] ?? "") + cheaper * (rest ? cents(rest[2] ?? "") : 0);
  expect(sum).toBe(cents(total?.[1] ?? ""));
  expect(sum).toBe(100_000);
});
