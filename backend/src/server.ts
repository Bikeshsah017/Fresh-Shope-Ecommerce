import {adminEvents} from "./adminEvents.js";
import { administration } from "./admin.js";
import { geography } from "./geo.js";
import { fulfillment } from "./fulfillment.js";
import { attachments } from "./attachments.js";
import { manage } from "./management.js";
import swagger from "swagger-ui-express";
import { specification } from "./openapi.js";
import path from "node:path";
import { access } from "node:fs/promises";
import { isIP } from "node:net";
import { services, background } from "./services.js";
import express from "express";
import { createServer } from "node:http";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { cfg, origins, prod, staffOrigins } from "./config.js";
import { accounts } from "./auth.js";
import { catalog } from "./catalog.js";
import { sales, expireOrders, webhook } from "./orders.js";
import { ops } from "./operations.js";
import { sockets } from "./realtime.js";
import { migrateMarket } from "./nepal.js";
await mongoose.connect(cfg.MONGODB_URI);
await migrateMarket();
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const app = express();
app.disable("x-powered-by");
if (prod && process.env.RAILWAY_SERVICE_ID) {
  // Railway's edge supplies X-Real-IP. Ignore any client-supplied forwarding chain.
  app.set("trust proxy", 1);
  app.use((req, _res, next) => {
    const ip = req.get("X-Real-IP");
    if (ip && isIP(ip)) req.headers["x-forwarded-for"] = ip;
    else delete req.headers["x-forwarded-for"];
    next();
  });
}
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const tileOrigin = new URL(
  process.env.MAP_TILE_ORIGIN || "https://tile.openstreetmap.org",
).origin;
app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    contentSecurityPolicy: {
      directives: {
        imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com", tileOrigin],
        connectSrc: [
          "'self'", cfg.CLIENT_URL, ...origins.map((o) => o.replace(/^http/, "ws")),
          "https://*.razorpay.com",
          "https://*.googleapis.com",
        ],
        scriptSrc: ["'self'", "https://checkout.razorpay.com"],
        frameSrc: ["'self'", "https://*.razorpay.com"],
        mediaSrc: ["'self'", "blob:"],
        upgradeInsecureRequests: prod ? [] : null,
      },
    },
  }),
  cors({ origin: origins, credentials: true }),
  cookieParser(),
);
app.get("/health", (_req, res) => res.json({ status: "up" }));
app.get("/ready", (_req, res) =>
  res
    .status(mongoose.connection.readyState === 1 ? 200 : 503)
    .json({ ready: mongoose.connection.readyState === 1 }),
);
app.post(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json", limit: "64kb" }),
  webhook,
);
app.use(express.json({ limit: "64kb" }));
app.use((req, res, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    ((!origins.includes(req.headers.origin || "") &&
      (req.headers.origin || req.cookies.fresh_session || req.cookies.fresh_staff_session)) ||
      req.get("X-Fresh-Request") !== "1")
  ) {
    res.status(403).json({ error: "Request origin or CSRF header rejected." });
    return;
  }
  next();
});
app.get("/api/v1/openapi.json", (_req, res) => res.json(specification()));
app.use("/api/docs", swagger.serve, swagger.setup(specification()));
app.use("/api/v1/auth", accounts);
app.use("/api/v1/admin",administration);
app.use(
  "/api/v1",
  geography,
  catalog,
  sales,
  ops,
  services,
  manage,
  attachments,
  fulfillment,
);
// Select the UI by public host, including the port for local Compose.
// API routes and health checks above must never fall through to an SPA.
async function portal(directory: string) {
  const index = path.resolve(directory, "index.html");
  await access(index);
  const router = express.Router();
  router.use(express.static(directory));
  router.get(/.*/, (req, res, next) => {
    if (req.path.startsWith("/assets/")) return next();
    res.sendFile(index);
  });
  return router;
}
if (process.env.WEB_DIST) {
  const shop = await portal(process.env.WEB_DIST);
  const staff = process.env.STAFF_DIST && await portal(process.env.STAFF_DIST);
  const staffHosts = new Set(staffOrigins.map((origin) => new URL(origin).host));
  const shopHost = new URL(cfg.CLIENT_URL).host;
  app.use((req, res, next) => {
    if (/^\/api(?:\/|$)/i.test(req.path)) return next();
    const host = req.get("host")?.toLowerCase() || "";
    if (staff && staffHosts.has(host)) return staff(req, res, next);
    if (prod && host !== shopHost) return next();
    if (staff && /^\/(admin|dashboard)\/?$/.test(req.path)) {
      return res.redirect(staffOrigins[0] + req.originalUrl);
    }
    shop(req, res, next);
  });
}
app.use((_req, res) =>
  res.status(404).json({ error: "Endpoint unavailable." }),
);
app.use(
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const status =
      err instanceof ZodError
        ? 422
        : err.code === 11000
          ? 409
          : err.status || 500;
    if (status >= 500)
      console.error(JSON.stringify({ level: "error", name: err.name, status }));
    res.status(status).json({
      error:
        err instanceof ZodError
          ? err.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
          : err.code === 11000
            ? "Record already exists."
            : status < 500
              ? err.message
              : "Service unavailable.",
    });
  },
);
const server = createServer(app);
const { io, watch, orderWatch } = sockets(server);
app.set("deliverySocket", io);
const stopAdminEvents=adminEvents();
const jobs = await background(io);
app.set("deliveryCache", jobs.redis);
const timer = setInterval(
  () =>
    expireOrders().catch(() => console.error("Reservation cleanup deferred")),
  60000,
);
server.listen(cfg.PORT, "0.0.0.0", () =>
  console.log(JSON.stringify({ service: "fresh-shope", port: cfg.PORT })),
);
async function stop() {
  clearInterval(timer);
  await stopAdminEvents();
  await jobs.close();
  await watch.close();
  await orderWatch.close();
  io.close();
  server.close();
  await mongoose.disconnect();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
