import { Hono } from "hono";
import type { Bindings } from "./env";
import { adminClientVerifications } from "./routes/admin-client-verifications";
import { adminProviderVerifications } from "./routes/admin-verifications";
import { auth } from "./routes/auth";
import { clientVerification } from "./routes/client-verification";
import { experiences } from "./routes/experiences";
import { favorites } from "./routes/favorites";
import { invitations, reservationInvitations } from "./routes/invitations";
import { notifications } from "./routes/notifications";
import { offers } from "./routes/offers";
import { provider } from "./routes/provider";
import { providerReservations } from "./routes/provider-reservations";
import { providerVerification } from "./routes/provider-verification";
import { providers } from "./routes/providers";
import { adminReports, experienceReports } from "./routes/reports";
import { reservationMessages } from "./routes/reservation-messages";
import { reservations } from "./routes/reservations";
import { reviews } from "./routes/reviews";

const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

const routes = app
  // Every answer depends on live data or on the session. Without this, Chrome keeps a 410
  // with no expiry, and a listing that becomes available again still shows as unavailable.
  .use(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  })
  .route("/admin/verifications/clients", adminClientVerifications)
  .route("/admin/verifications/providers", adminProviderVerifications)
  .route("/auth", auth)
  .route("/experiences", experiences)
  .route("/experiences", experienceReports)
  .route("/admin/reports", adminReports)
  .route("/favorites", favorites)
  .route("/invitations", invitations)
  .route("/offers", offers)
  .route("/providers", providers)
  // Before "/provider": once a route answers, the provider middleware does not run again.
  .route("/provider/reservations", providerReservations)
  .route("/provider/verification", providerVerification)
  .route("/provider", provider)
  // Before "/reservations": invitation, group and message routes handle their own guards.
  .route("/reservations", reservationInvitations)
  .route("/reservations", reservationMessages)
  .route("/reservations", reservations)
  .route("/client", clientVerification)
  .route("/notifications", notifications)
  .route("/reviews", reviews)
  .get("/health", async (c) => {
    try {
      await c.env.DB.prepare("SELECT 1").first();
      return c.json({ status: "ok", env: c.env.APP_ENV, db: "ok" } as const, 200);
    } catch {
      return c.json({ status: "degraded", env: c.env.APP_ENV, db: "error" } as const, 503);
    }
  })
  .notFound((c) => c.json({ error: "not_found" }, 404));

export type AppType = typeof routes;
export default app;
