import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import routeTree from "./routeTree.gen.ts?raw";
import { SiteFooter, siteFooterColumns } from "./site-footer";

const routeSources = import.meta.glob<string>("./routes/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});
const routeFiles = ["experiencias.index", "ofertas", "experiencias.$id", "cuenta"];

describe("SiteFooter", () => {
  it("renders the page footer with its link columns", () => {
    const html = renderToStaticMarkup(<SiteFooter />);
    expect(html).toMatch(/^<footer/);
    for (const column of siteFooterColumns) expect(html).toContain(`aria-label="${column.title}"`);
  });

  it("only links to pages that exist in the app", () => {
    const hrefs = siteFooterColumns.flatMap((column) => column.links.map((link) => link.href));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(routeTree).toContain(`fullPath: '${href}'`);
  });

  it.each(routeFiles)("is shown on the %s page", (file) => {
    expect(routeSources[`./routes/${file}.tsx`]).toContain("<SiteFooter />");
  });
});
