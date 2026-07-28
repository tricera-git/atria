import { prisma } from "@/lib/prisma";
import { generateToken, hashToken } from "@/lib/crypto";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { verifyPassword } from "./password";
import {
  createSession,
  revokeOtherSessions,
  type RequestMeta,
} from "./session";
import type { User } from "@/generated/prisma/client";

const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;

// Mints a single-use login token for a user (magic links, admin login-as
// handoffs). Only the hash is stored; the raw token goes into a URL once.
export async function mintLoginToken(
  userId: string,
  ttlMs: number = MAGIC_LINK_TTL_MS,
): Promise<string> {
  const token = generateToken();
  await prisma.magicLinkToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + ttlMs),
    },
  });
  return token;
}

export type LoginResult =
  | { ok: true; token: string; user: User }
  | { ok: false; error: "invalid_credentials" };

// Establishes a session for an authenticated user and enforces
// one-session-per-user: prior sessions are terminated and the user is
// notified by email (codex §7).
async function establishSession(
  user: User,
  meta: RequestMeta,
  method: "password" | "magic_link",
): Promise<string> {
  const { token, session } = await createSession(user.id, meta);
  const terminated = await revokeOtherSessions(
    user.id,
    session.id,
    "second_login",
  );
  if (terminated > 0) {
    await sendMail({
      to: user.email,
      subject: "Your previous session was ended",
      text: "Your previous login session was ended because you signed in on another device. If this wasn't you, reset your password immediately.",
    });
  }
  await audit({
    actorUserId: user.id,
    action: "auth.login",
    entityType: "UserSession",
    entityId: session.id,
    metadata: { method, terminatedSessions: terminated },
  });
  return token;
}

export async function loginWithPassword(
  email: string,
  password: string,
  meta: RequestMeta = {},
): Promise<LoginResult> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  // Verify against a dummy hash on unknown email to keep timing uniform.
  if (!user?.passwordHash || user.status !== "ACTIVE") {
    await verifyPassword(
      "$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      password,
    );
    return { ok: false, error: "invalid_credentials" };
  }
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    await audit({
      actorUserId: user.id,
      action: "auth.login_failed",
      entityType: "User",
      entityId: user.id,
    });
    return { ok: false, error: "invalid_credentials" };
  }
  const token = await establishSession(user, meta, "password");
  return { ok: true, token, user };
}

// Always resolves without revealing whether the email exists.
export async function requestMagicLink(
  email: string,
  baseUrl: string,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!user || user.status !== "ACTIVE") return;

  const token = await mintLoginToken(user.id);
  await sendMail({
    to: user.email,
    subject: "Your sign-in link",
    text: `Sign in using this link (valid for 15 minutes, single use):\n${baseUrl}/auth/magic?token=${token}`,
  });
}

export async function consumeMagicLink(
  token: string,
  meta: RequestMeta = {},
): Promise<LoginResult> {
  // Atomically mark the token used so it is single-use even under
  // concurrent requests.
  const claimed = await prisma.magicLinkToken.updateMany({
    where: {
      tokenHash: hashToken(token),
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) return { ok: false, error: "invalid_credentials" };

  const record = await prisma.magicLinkToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!record || record.user.status !== "ACTIVE") {
    return { ok: false, error: "invalid_credentials" };
  }
  const sessionToken = await establishSession(record.user, meta, "magic_link");
  return { ok: true, token: sessionToken, user: record.user };
}
