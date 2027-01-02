import { Router, type RequestHandler } from "express";
import { randomBytes, createHash } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { User, Token } from "./models.js";
import { cfg, origins, prod, singleOrigin, staffOrigins } from "./config.js";
export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const displayName = z.string().trim().min(2).max(80);
const emailHandle = (email: string) => email.split("@")[0];
export const profile = (u: any) => ({
  id: String(u._id),
  // Older registrations stored the same placeholder for every customer.
  name: u.role === "customer" && u.name === "Shopper" ? emailHandle(u.email) : u.name,
  email: u.email,
  role: u.role,
  verified: u.verified,
});
export async function identify(token: string) {
  let claims;
  try {
    claims = jwt.verify(token, cfg.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
      issuer: "fresh-shope",
    }) as jwt.JwtPayload;
  } catch {
    fail(401, "Please sign in again.");
  }
  if (
    !claims.sub ||
    !claims.sid ||
    !(await Token.exists({
      user: claims.sub,
      family: claims.sid,
      kind: "session",
      expires: { $gt: new Date() },
    }))
  )
    fail(401, "Session expired.");
  const u = await User.findById(claims.sub);
  if (!u || u.restricted) fail(401, "Please sign in again.");
  return u;
}
export const auth: RequestHandler = async (req, res, next) => {
  if (res.locals.user) {
    next();
    return;
  }
  res.locals.user = await identify(
    (req.headers.authorization || "").replace(/^Bearer /, ""),
  );
  next();
};
export function allow(...roles: string[]): RequestHandler {
  return (_req, res, next) => {
    if (!roles.includes(res.locals.user.role)) fail(403, "Permission denied.");
    next();
  };
}
const cookie = {
  httpOnly: true,
  secure: prod,
  sameSite: (prod && !singleOrigin ? "none" : "lax") as "none" | "lax",
  path: "/api/v1/auth",
};
async function issue(
  u: any,
  res: any,
  family = randomBytes(24).toString("hex"),
) {
  if (!u || u.restricted) fail(403, "Account unavailable.");
  if (res.locals.staffPortal && u.role === "customer")
    fail(403, "A staff account is required.");
  const enterStaff = res.locals.mainSignIn && u.role !== "customer";
  if (enterStaff && !res.locals.staffOrigin)
    fail(503, "Staff workspace is not configured.");
  if (res.locals.storefront && u.role !== "customer" && !enterStaff)
    fail(401, "Please sign in again.");
  if (res.locals.mainSignIn) {
    const previous = ["fresh_session", "fresh_staff_session"];
    const digests = previous
      .map((name) => res.req.cookies[name])
      .filter(Boolean)
      .map(hash);
    if (digests.length)
      await Token.deleteMany({ kind: "session", digest: { $in: digests } });
    res.clearCookie(
      enterStaff ? "fresh_session" : "fresh_staff_session",
      cookie,
    );
  }
  const raw = randomBytes(48).toString("base64url");
  await Token.create({
    user: u._id,
    digest: hash(raw),
    kind: "session",
    family,
    expires: new Date(Date.now() + 7 * 86400000),
  });
  res.cookie(
    enterStaff ? "fresh_staff_session" : res.locals.sessionCookie,
    raw,
    {
      ...cookie,
      maxAge: 7 * 86400000,
    },
  );
  if (enterStaff) {
    res.set("Cache-Control", "no-store").json({
      data: {
        workspace: res.locals.staffOrigin,
        home: u.role === "admin" ? "/admin" : "/dashboard",
      },
    });
    return;
  }
  res.json({
    data: {
      user: profile(u),
      access: jwt.sign({ sid: family }, cfg.JWT_ACCESS_SECRET, {
        subject: String(u._id),
        issuer: "fresh-shope",
        expiresIn: "15m",
      }),
    },
  });
}
const email = z.string().trim().email().max(254).toLowerCase();
const password = z.string().min(10).max(128);
export const accounts = Router();
accounts.use(
  rateLimit({
    windowMs:
      cfg.NODE_ENV === "test" && process.env.BROWSER_FIXTURE === "1"
        ? 5000
        : 60000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
function matchingOrigin(candidates: string[], source?: string) {
  const hostname =
    source && URL.canParse(source) ? new URL(source).hostname : undefined;
  return (
    candidates.find((value) => new URL(value).hostname === hostname) ||
    candidates[0]
  );
}
accounts.get("/portals", (req, res) => {
  const source = req.get("origin") || req.get("referer");
  const storeOrigins = [
    cfg.CLIENT_URL,
    ...origins.filter((o) => !staffOrigins.includes(o)),
  ];
  res.json({
    data: {
      storefront: matchingOrigin(storeOrigins, source),
    },
  });
});
accounts.use((req, res, next) => {
  res.locals.staffPortal = req.path.startsWith("/staff/");
  const origin = req.get("origin");
  if (singleOrigin) {
    if (origin && origin !== cfg.CLIENT_URL) fail(403, "Invalid portal origin.");
    if (res.locals.staffPortal !== (req.get("X-Fresh-App") === "staff"))
      fail(403, "Use the correct sign-in portal.");
  } else if (origin && res.locals.staffPortal !== staffOrigins.includes(origin))
    fail(403, "Use the correct sign-in portal.");
  res.locals.storefront =
    !res.locals.staffPortal && req.get("X-Fresh-App") === "storefront";
  res.locals.mainSignIn =
    res.locals.storefront &&
    ["/login", "/register"].includes(req.path);
  res.locals.staffOrigin = singleOrigin
    ? cfg.CLIENT_URL + "/staff/"
    : matchingOrigin(staffOrigins, origin);
  res.locals.sessionCookie = res.locals.staffPortal
    ? "fresh_staff_session"
    : "fresh_session";
  next();
});
accounts.post("/register", async (req, res) => {
  const v = z.object({ email, password, name: displayName.optional() }).parse(req.body);
  const u = await User.create({
    name: v.name ?? emailHandle(v.email),
    email: v.email,
    hash: await argon2.hash(v.password, { type: argon2.argon2id }),
  });
  res.status(201);
  await issue(u, res);
});
accounts.post("/login", async (req, res) => {
  const v = z.object({ email, password: z.string().max(128) }).parse(req.body);
  const u = await User.findOne({ email: v.email }).select("+hash");
  if (!u || !(await argon2.verify(u.hash, v.password)))
    fail(401, "Email or password is incorrect.");
  await issue(u, res);
});
accounts.post(["/refresh", "/staff/refresh"], async (req, res) => {
  const t = await Token.findOneAndDelete({
    digest: hash(String(req.cookies[res.locals.sessionCookie] || "")),
    kind: "session",
    expires: { $gt: new Date() },
  });
  if (!t) fail(401, "Session expired.");
  await issue(await User.findById(t.user), res, t.family);
});
accounts.post(["/logout", "/staff/logout"], async (req, res) => {
  await Token.deleteOne({
    digest: hash(String(req.cookies[res.locals.sessionCookie] || "")),
    kind: "session",
  });
  res.clearCookie(res.locals.sessionCookie, cookie).sendStatus(204);
});
