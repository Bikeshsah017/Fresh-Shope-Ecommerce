import { OAuth2Client } from "google-auth-library";
import { Router, type RequestHandler } from "express";
import { randomBytes, createHash } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { mailTransport } from "./mail.js";
import { User, Token } from "./models.js";
import { cfg, prod } from "./config.js";
export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const profile = (u: any) => ({
  id: String(u._id),
  name: u.name,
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
  sameSite: (prod ? "none" : "lax") as "none" | "lax",
  path: "/api/v1/auth",
};
async function issue(
  u: any,
  res: any,
  family = randomBytes(24).toString("hex"),
  verificationEmailSent?: boolean,
) {
  if(!u || u.restricted)fail(403,"Account unavailable.");
  const raw = randomBytes(48).toString("base64url");
  await Token.create({
    user: u._id,
    digest: hash(raw),
    kind: "session",
    family,
    expires: new Date(Date.now() + 7 * 86400000),
  });
  res.cookie("fresh_session", raw, { ...cookie, maxAge: 7 * 86400000 });
  res.json({
    data: {
      user: profile(u),
      verificationEmailSent,
      access: jwt.sign({ sid: family }, cfg.JWT_ACCESS_SECRET, {
        subject: String(u._id),
        issuer: "fresh-shope",
        expiresIn: "15m",
      }),
    },
  });
}
async function mailToken(u: any, kind: string) {
  const raw = randomBytes(32).toString("hex");
  await Token.create({
    user: u._id,
    kind,
    digest: hash(raw),
    expires: new Date(Date.now() + 1800000),
  });
  const url = cfg.CLIENT_URL + "/" + kind + "#" + raw;
  if (process.env.SMTP_HOST) {
    await mailTransport()
      .sendMail({
        from: process.env.SMTP_FROM || "Fresh Shope <shop@localhost>",
        to: u.email,
        subject: "Fresh Shope account " + kind,
        text: url,
      });
  } else if (!prod) {
    const fs = await import("node:fs/promises");
    await fs.mkdir(".local/mail", { recursive: true });
    await fs.writeFile(".local/mail/" + u._id + "-" + kind + ".txt", url, {
      mode: 0o600,
    });
  } else fail(503, "Account email is unavailable.");
}
const email = z.string().email().max(254).trim().toLowerCase();
const password = z.string().min(10).max(128);
export const accounts = Router();
// Session refreshes and logout should not exhaust the password-attempt budget.
accounts.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }));
accounts.use(
  ["/login", "/google", "/register", "/forgot", "/reset", "/verify", "/resend-verification"],
  rateLimit({ windowMs: 60000, limit: 40, standardHeaders: true, legacyHeaders: false }),
);
accounts.post("/google", async (req, res) => {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) fail(503, "Google sign-in unavailable.");
  const token = z.string().max(10000).parse(req.body.credential);
  const ticket = await new OAuth2Client(audience)
    .verifyIdToken({ idToken: token, audience })
    .catch(() => fail(401, "Google sign-in failed."));
  const v = ticket.getPayload();
  if (!v?.email_verified || !v.email || !v.sub)
    fail(401, "Verified email required.");
  let u = await User.findOne({ googleSub: v.sub });
  if (!u) {
    if (await User.exists({ email: v.email.toLowerCase() }))
      fail(409, "Use the original sign-in method.");
    u = await User.create({
      email: v.email.toLowerCase(),
      name: v.name || "Shopper",
      hash: await argon2.hash(randomBytes(40).toString("hex")),
      googleSub: v.sub,
      verified: true,
    });
  }
  await issue(u, res);
});
accounts.post("/register", async (req, res) => {
  const v = z
    .object({ name: z.string().trim().min(2).max(80), email, password })
    .parse(req.body);
  const u = await User.create({
    name: v.name,
    email: v.email,
    hash: await argon2.hash(v.password, { type: argon2.argon2id }),
  });
  // A temporary mail provider failure must not strand an already-created account.
  let sent = true;
  try {
    await mailToken(u, "verify");
  } catch {
    sent = false;
    console.error("Account verification email could not be delivered.");
  }
  res.status(201);
  await issue(u, res, undefined, sent);
});
accounts.post("/login", async (req, res) => {
  const v = z.object({ email, password: z.string().max(128) }).parse(req.body);
  const u = await User.findOne({ email: v.email }).select("+hash");
  if (!u || !(await argon2.verify(u.hash, v.password)))
    fail(401, "Email or password is incorrect.");
  await issue(u, res);
});
accounts.post("/refresh", async (req, res) => {
  const t = await Token.findOneAndDelete({
    digest: hash(String(req.cookies.fresh_session || "")),
    kind: "session",
    expires: { $gt: new Date() },
  });
  if (!t) fail(401, "Session expired.");
  await issue(await User.findById(t.user), res, t.family);
});
accounts.post("/logout", async (req, res) => {
  await Token.deleteOne({
    digest: hash(String(req.cookies.fresh_session || "")),
    kind: "session",
  });
  res.clearCookie("fresh_session", cookie).sendStatus(204);
});
accounts.post("/forgot", async (req, res) => {
  const u = await User.findOne({ email: email.parse(req.body.email) });
  if (u) {
    try {
      await mailToken(u, "reset");
    } catch {
      console.error("Account recovery email could not be delivered.");
    }
  }
  res.json({ data: "If the account exists, a recovery link is on its way." });
});
accounts.post("/resend-verification", auth, async (_req, res) => {
  const u = res.locals.user;
  if (u.verified) return res.json({ data: "Email already verified." });
  try {
    await mailToken(u, "verify");
  } catch {
    fail(503, "Verification email is temporarily unavailable. Please retry later.");
  }
  res.json({ data: "Verification link sent." });
});
for (const kind of ["reset", "verify"])
  accounts.post("/" + kind, async (req, res) => {
    const raw = z.string().length(64).parse(req.body.token);
    const newHash =
      kind === "reset"
        ? await argon2.hash(password.parse(req.body.password))
        : undefined;
    const t = await Token.findOneAndDelete({
      digest: hash(raw),
      kind,
      expires: { $gt: new Date() },
    });
    if (!t) fail(400, "This link is invalid or expired.");
    await User.updateOne(
      { _id: t.user },
      newHash ? { hash: newHash } : { verified: true },
    );
    if (newHash)
      await Token.deleteMany({
        user: t.user,
        kind: { $in: ["session", "reset"] },
      });
    res.json({ data: "Account updated." });
  });
