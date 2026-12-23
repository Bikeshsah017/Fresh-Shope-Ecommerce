import type { Role } from "@fresh/contracts";

// Only return customers to routes that are intended for their account.
const customerRoutes =
  /^\/(?:account|activity|addresses|checkout|orders(?:\/[^/?#]+)?|assistant|support|notifications|track)\/?(?:[?#].*)?$/i;

export function loginDestination(role: Role, from?: unknown): string {
  if (role === "admin")
    return typeof from === "string" && /^\/admin\/?(?:[?#].*)?$/i.test(from)
      ? from
      : "/admin";
  if (role !== "customer") return "/dashboard";
  return typeof from === "string" && customerRoutes.test(from) && !from.includes("\\")
    ? from
    : "/";
}
