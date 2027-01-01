import fs from "node:fs/promises";
import path from "node:path";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import dotenv from "dotenv";
dotenv.config({ path: "backend/.env" });
const root = process.cwd(),
  dir = path.resolve(".local/browser-" + randomBytes(6).toString("hex"));
await fs.mkdir(dir, { recursive: true });
const name = "fresh_browser_" + randomBytes(6).toString("hex");
const uri = new URL(
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27018/?replicaSet=rs0",
);
uri.pathname = "/" + name;
Object.assign(process.env, {
  NODE_ENV: "test",
  BROWSER_FIXTURE: "1",
  PORT: "4063",
  STAFF_CLIENT_ORIGINS: "http://127.0.0.1:4064",
  CLIENT_URL: "http://127.0.0.1:4063",
  CORS_ALLOWED_ORIGINS: "http://127.0.0.1:4063,http://127.0.0.1:4064",
  MONGODB_URI: uri.href,
  JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
  WEB_DIST: path.join(root, "frontend/dist"),
  REDIS_URL: "",
  SMTP_HOST: "",
  RESEND_API_KEY: "",
  RAZORPAY_MODE: "off",
});
await fs.writeFile(
  ".local/browser-fixture.json",
  JSON.stringify({ dir, name }),
);
process.chdir(dir);
execFileSync(process.execPath, [path.join(root, "backend/dist/seed.js")], {
  env: process.env,
});
process.chdir(root);
// Isolated provider for the browser suite. Production never imports this fixture.
const provider = createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  res.setHeader("Content-Type", "application/json");
  if (u.pathname.startsWith("/route/v1/driving/")) {
    const coordinates = u.pathname
      .split("/")
      .pop()
      .split(";")
      .map((pair) => pair.split(",").map(Number));
    res.end(
      JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 1250,
            duration: 300,
            geometry: { type: "LineString", coordinates },
            legs: [
              {
                steps: [{ name: "Fixture road", maneuver: { type: "depart" } }],
              },
            ],
          },
        ],
      }),
    );
  } else
    res.end(
      JSON.stringify({
        features: [
          {
            geometry: { type: "Point", coordinates: [85.33, 27.72] },
            properties: {
              name: "Fixture Market Road",
              city: "Kathmandu",
              postcode: "3060801",
            },
          },
        ],
      }),
    );
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
process.env.GEOCODING_API_URL = process.env.ROUTING_API_URL =
  "http://127.0.0.1:" + provider.address().port;
const { preview } = await import("vite");
const staffServer = await preview({
  configFile: false,
  root: path.join(root, "admin"),
  preview: {
    host: "127.0.0.1",
    port: 4064,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:4063",
      "/socket.io": { target: "http://127.0.0.1:4063", ws: true },
    },
  },
});
await import("../backend/dist/server.js");
// Playwright's teardown removes the fixture marker after closing its database.
// Exit the fixture directly on Windows, where process-tree signals can be unavailable.
const marker = path.join(root, ".local/browser-fixture.json");
const monitor = setInterval(async () => {
  try {
    await fs.access(marker);
  } catch (error) {
    if (error.code === "ENOENT") {
      clearInterval(monitor);
      provider.close();
      staffServer.httpServer.close();
      process.emit("SIGTERM");
    }
  }
}, 500);
