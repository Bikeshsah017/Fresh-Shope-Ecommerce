import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:https";
import { request } from "node:http";
import assert from "node:assert/strict";
import { verifyCookies } from "./verify-cookies.mjs";

// Every run owns its containers and its disposable data. Never load backend/.env.
const project = "verify" + randomBytes(6).toString("hex");
const env = {
  ...process.env,
  VERIFY_SECRET: randomBytes(32).toString("hex"),
  BOOTSTRAP_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
};
const compose = (...args) =>
  execFileSync(
    "docker",
    [
      "compose",
      "--env-file",
      empty,
      "-f",
      "docker-compose.verify.yml",
      "-p",
      project,
      ...args,
    ],
    { env, stdio: "inherit" },
  );
const mongo = (...args) => compose("exec", "-T", "mongo", ...args);
const email = "admin@fresh.invalid";
const dir = mkdtempSync(join(tmpdir(), "fresh-https-"));
const empty = join(dir, "empty.env");
const key = join(dir, "key.pem"),
  cert = join(dir, "cert.pem");
let router;
let started = false;
try {
  writeFileSync(empty, "");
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
      "-addext",
      "subjectAltName=DNS:*.fresh.test",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "pipe" },
  );
  started = true;
  compose("up", "-d", "--build", "--wait", "--wait-timeout", "240");
  compose("cp", "docs/catalog.example.json", "backend:/tmp/catalog.json");
  compose(
    "exec",
    "-T",
    "-e",
    "BOOTSTRAP_ADMIN_PASSWORD",
    "-e",
    "BOOTSTRAP_DATABASE=release_check",
    "-e",
    "BOOTSTRAP_CATALOG=/tmp/catalog.json",
    "backend",
    "node",
    "dist/bootstrap.js",
  );
  const api = "http://127.0.0.1:4464";
  for (const path of ["/health", "/ready"])
    assert.equal((await fetch(api + path)).status, 200);
  const customer = {
    email: "customer@fresh.test",
    password: randomBytes(16).toString("hex"),
  };
  const accountRequest = (action, body) =>
    fetch(api + "/api/v1/auth/" + action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Fresh-Request": "1",
        "X-Fresh-App": "storefront",
        Origin: "https://shop.fresh.test:4463",
      },
      body: JSON.stringify(body),
    });
  const signup = await accountRequest("register", customer);
  assert.equal(signup.status, 201);
  const { data } = await signup.json();
  assert.equal(data.user.verified, false);
  assert.equal(data.user.role, "customer");
  assert(data.access);
  assert.equal((await accountRequest("login", customer)).status, 200);
  console.log("Customer signup and login passed without email delivery.");
  mongo(
    "mongodump",
    "--db=release_check",
    "--archive=/tmp/release.gz",
    "--gzip",
    "--quiet",
  );
  mongo(
    "mongorestore",
    "--archive=/tmp/release.gz",
    "--gzip",
    "--nsFrom=release_check.*",
    "--nsTo=recovered.*",
    "--stopOnError",
    "--quiet",
  );
  mongo(
    "mongosh",
    "--quiet",
    "--eval",
    `
    const src=db.getSiblingDB("release_check"), recovered=db.getSiblingDB("recovered");
    const equal=(a,b)=>{if(a!==b) throw Error("Restore mismatch: "+a+" != "+b)};
    for (const name of src.getCollectionNames()) {
      equal(src[name].countDocuments({}), recovered[name].countDocuments({}));
      equal(src[name].getIndexes().length, recovered[name].getIndexes().length);
    }
    equal(recovered.users.countDocuments({}),2);
    equal(recovered.tokens.countDocuments({kind:{$in:["verify","reset"]}}),0);
    equal(recovered.users.countDocuments({role:"admin"}),1);
    const product=recovered.products.findOne({sku:"FS-0001"});
    equal(product.price,20000);
    equal(recovered.inventorybatches.findOne({product:product._id}).qty,5);
    equal(recovered.deliveryslots.countDocuments({}),7);
    print("Backup restored into recovered. Counts, indexes, admin, prices, stock and slots passed.");
  `,
  );
  router = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (req, res) => {
      const proxy = request(
        {
          hostname: "127.0.0.1",
          port: 4464,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (up) => {
          res.writeHead(up.statusCode, up.headers);
          up.pipe(res);
        },
      );
      proxy.on("error", () => res.writeHead(502).end());
      req.pipe(proxy);
    },
  );
  await new Promise((resolve, reject) =>
    router.once("error", reject).listen(4463, "127.0.0.1", resolve),
  );
  await verifyCookies({
    store: "https://shop.fresh.test:4463",
    staff: "https://staff.fresh.test:4463",
    api: "https://shop.fresh.test:4463",
    email,
    password: env.BOOTSTRAP_ADMIN_PASSWORD,
    local: true,
  });
} finally {
  router?.close();
  try {
    if (started) compose("down", "--volumes", "--rmi", "local");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
