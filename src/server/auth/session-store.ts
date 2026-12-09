import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/server/db";
import { verifyPassword } from "./password";

export const SESSION_TTL_DAYS = 30;
export const LOGIN_POLICY = { maxFailures: 5, windowMinutes: 15 } as const;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: Db, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 3600_000);
  await db.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

export async function findStudentBySessionToken(db: Db, token: string) {
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { profile: true } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.profile) return null;
  return session.user.profile;
}

export async function deleteSession(db: Db, token: string) {
  await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export type LoginResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "rate_limited" };

/** Verify credentials with per-email rate limiting. Errors never reveal whether the email exists. */
export async function attemptLogin(db: Db, rawEmail: string, password: string, now = new Date()): Promise<LoginResult> {
  const email = rawEmail.trim().toLowerCase();
  const since = new Date(now.getTime() - LOGIN_POLICY.windowMinutes * 60_000);
  const failures = await db.loginAttempt.count({ where: { email, success: false, createdAt: { gte: since } } });
  if (failures >= LOGIN_POLICY.maxFailures) return { ok: false, reason: "rate_limited" };

  const user = await db.user.findUnique({ where: { email } });
  // Always run a hash comparison to keep timing similar for unknown emails.
  const valid = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyPassword(password, "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
  await db.loginAttempt.create({ data: { email, success: Boolean(user && valid) } });
  if (!user || !valid) return { ok: false, reason: "invalid" };
  return { ok: true, userId: user.id };
}
