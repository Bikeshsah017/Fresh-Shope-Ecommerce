import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
const dst = new URL("../backend/.env", import.meta.url);
const exists = fs.existsSync(dst);
let config = fs.readFileSync(exists ? dst : new URL("../backend/.env.example", import.meta.url), "utf8");
const parsed = parseEnv(config);
if (parsed.NODE_ENV === "production" || process.env.NODE_ENV === "production") {
  throw Error("Development setup is disabled in production.");
}
function setMissing(key, value) {
  if (parsed[key]) return;
  const line = new RegExp("^" + key + "=[^\\r\\n]*$", "m");
  if (line.test(config)) config = config.replace(line, key + "=" + value);
  else config = config.trimEnd() + "\n" + key + "=" + value + "\n";
}
setMissing("JWT_ACCESS_SECRET", randomBytes(48).toString("hex"));
for (const role of ["admin", "warehouse", "dispatch", "support", "delivery", "customer"]) {
  const key = "DEV_" + role.toUpperCase();
  setMissing(key + "_EMAIL", role + "@fresh.example");
  setMissing(key + "_PASSWORD", randomBytes(24).toString("base64url"));
}
fs.writeFileSync(dst, config, { mode: 0o600 });
fs.chmodSync(dst, 0o600);
console.log("Development credentials are in backend/.env (ignored by Git). Run npm run seed to create missing accounts.");
