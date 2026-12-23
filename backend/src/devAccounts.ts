import { randomBytes } from "node:crypto";
import { z } from "zod";

export const devRoles = ["admin", "warehouse", "dispatch", "support", "delivery", "customer"] as const;

// Only the development seeder consumes these values; authentication always uses
// the stored Argon2 hash and database role, never an environment password.
export function devAccounts(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV === "production") throw Error("Development accounts are disabled in production.");
  const accounts = devRoles.map(role => {
    const prefix = "DEV_" + role.toUpperCase();
    const email = z.string().email().max(254).parse((env[prefix + "_EMAIL"] || role + "@fresh.example").trim().toLowerCase());
    const password = env[prefix + "_PASSWORD"] || randomBytes(18).toString("base64url");
    if (password.length < 12 || password.length > 128 || /\s/.test(password))
      throw Error(prefix + "_PASSWORD must contain 12–128 non-whitespace characters.");
    return { role, email, password };
  });
  if (new Set(accounts.map(a => a.email)).size !== accounts.length)
    throw Error("Development account email addresses must be unique.");
  return accounts;
}
