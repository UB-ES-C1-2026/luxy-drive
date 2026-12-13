import { expect, test } from "../support/actors";

// TR-011 · Pulido visual (Footer) — https://trello.com/c/hHKySM9Z

test("TR-011 · C1 · El pie aparece en catálogo, ofertas, detalle y cuenta", async ({ signUp }) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const listing = await provider.publishListing();
  const page = await client.context.newPage();

  for (const path of ["/experiencias", "/ofertas", `/experiencias/${listing.id}`, "/cuenta"]) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await footer.scrollIntoViewIfNeeded();
    await expect(footer, `pie en ${path}`).toBeVisible();
  }
});
