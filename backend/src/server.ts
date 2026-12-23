import {adminEvents} from "./adminEvents.js";
import { administration } from "./admin.js";
import { geography } from "./geo.js";
import { fulfillment } from "./fulfillment.js";
import { attachments } from "./attachments.js";
import { manage } from "./management.js";
import swagger from "swagger-ui-express";
import { specification } from "./openapi.js";
import path from "node:path";
import { services, background } from "./services.js";
import express from "express";
import { createServer } from "node:http";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { cfg, origins } from "./config.js";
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
// Trust only the known number of proxy hops; never blindly trust forwarded headers.
app.set("trust proxy", cfg.TRUST_PROXY_HOPS || false);
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const tileOrigin = new URL(
  process.env.MAP_TILE_ORIGIN || "https://tile.openstreetmap.org",
).origin;
app.use(
  helmet({
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", "https://accounts.google.com/gsi/client", "https://checkout.razorpay.com"],
        frameSrc: ["'self'", "https://accounts.google.com", "https://api.razorpay.com", "https://checkout.razorpay.com"],
        connectSrc: ["'self'", "https://accounts.google.com/gsi/", "https://api.razorpay.com", "https://checkout.razorpay.com", "https://lumberjack.razorpay.com", "https://fcmregistrations.googleapis.com", "https://firebaseinstallations.googleapis.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style"],
        imgSrc: ["'self'", "data:", "blob:", tileOrigin, "https://res.cloudinary.com", "https://*.googleusercontent.com", "https://*.razorpay.com"],
        upgradeInsecureRequests: cfg.NODE_ENV === "production" ? [] : null,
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
      (req.headers.origin || req.cookies.fresh_session)) ||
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
if (process.env.WEB_DIST) {
  app.use(express.static(process.env.WEB_DIST));
  app.get(/^(?![/]api(?:[/]|$)).*/, (_req, res) =>
    res.sendFile(path.resolve(process.env.WEB_DIST!, "index.html")),
  );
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
server.listen(cfg.PORT, () =>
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
