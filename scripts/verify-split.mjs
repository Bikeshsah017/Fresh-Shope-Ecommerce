// Run after building the API and both Vercel bundles with the socket URL below.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";
import { preview } from "vite";
import { verifyCookies } from "./verify-cookies.mjs";

const store = "https://shop.fresh.test:4463";
const socketOrigin = "https://api.fresh.test:4463";
const target = "http://127.0.0.1:4464";
const name = "fresh_split_" + randomBytes(10).toString("hex");
const uri = "mongodb://127.0.0.1:27018/" + name + "?replicaSet=rs0";
const password = randomBytes(24).toString("hex");
const dir = mkdtempSync(join(tmpdir(), "fresh-split-"));
const env = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  NODE_ENV: "production",
  RENDER: "true",
  PORT: "4464",
  MONGODB_URI: uri,
  JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
  SINGLE_ORIGIN: "true",
  CLIENT_URL: store,
};
let api, site;
try {
  const openssl =
    process.env.OPENSSL ||
    (process.platform === "win32"
      ? "C:/Program Files/Git/usr/bin/openssl.exe"
      : "openssl");
  execFileSync(
    openssl,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=*.fresh.test",
      "-keyout",
      "key.pem",
      "-out",
      "cert.pem",
    ],
    { cwd: dir, stdio: "pipe" },
  );
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  execFileSync(process.execPath, [resolve("backend/dist/bootstrap.js")], {
    env: {
      ...env,
      BOOTSTRAP_DATABASE: name,
      BOOTSTRAP_ADMIN_PASSWORD: password,
    },
    cwd: dir,
    stdio: "inherit",
  });
  api = spawn(process.execPath, [resolve("backend/dist/server.js")], {
    cwd: dir,
    env,
    stdio: "inherit",
  });
  for (let n = 0; n < 100 && api.exitCode === null; n++) {
    if (
      await fetch(target + "/ready")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await delay(250);
  }
  assert.equal(api.exitCode, null);
  assert.equal((await fetch(target + "/ready")).status, 200);
  const forbidden = await fetch(target + "/api/v1/auth/staff/refresh", {
    method: "POST",
    headers: {
      Origin: "https://other.test",
      "X-Fresh-Request": "1",
      "X-Fresh-App": "staff",
    },
  });
  assert.equal(forbidden.status, 403);

  // Simulate the public HTTPS proxy. Only the separate API host serves sockets.
  site = await preview({
    configFile: false,
    root: resolve("frontend"),
    plugins: [
      {
        name: "split-routing",
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const path = req.url.split("?")[0];
            if (
              path.startsWith("/socket.io/") &&
              req.headers.host !== new URL(socketOrigin).host
            )
              return res.writeHead(404).end();
            if (
              path.startsWith("/staff/") &&
              req.headers.accept?.includes("text/html")
            )
              req.url = "/staff/index.html";
            next();
          });
        },
      },
    ],
    preview: {
      host: "127.0.0.1",
      port: 4463,
      strictPort: true,
      https: {
        key: readFileSync(join(dir, "key.pem")),
        cert: readFileSync(join(dir, "cert.pem")),
      },
      proxy: { "/api": target, "/socket.io": { target, ws: true } },
    },
  });
  await verifyCookies({
    store,
    staff: store,
    api: store,
    socketOrigin,
    email: "admin@fresh.invalid",
    password,
    local: true,
  });
} finally {
  await site?.close();
  if (api && api.exitCode === null) {
    const closed = once(api, "exit");
    api.kill();
    await closed;
  }
  if (mongoose.connection.name === name)
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  rmSync(dir, { recursive: true, force: true });
}
