import fs from "node:fs";
import { randomBytes } from "node:crypto";
const dst = new URL("../backend/.env", import.meta.url);
if (!fs.existsSync(dst)) {
  const template = fs.readFileSync(
    new URL("../backend/.env.example", import.meta.url),
    "utf8",
  );
  fs.writeFileSync(
    dst,
    template.replace(
      "JWT_ACCESS_SECRET=",
      "JWT_ACCESS_SECRET=" + randomBytes(48).toString("hex"),
    ),
    { mode: 0o600 },
  );
}
