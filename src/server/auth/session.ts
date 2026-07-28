import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { generateToken, hashToken } from "@/lib/crypto";
import type { User, UserSession } from "@/generated/prisma/client";

export const SESSION_COOKIE = "fyf_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const LAST_SEEN_REFRESH_MS = 5 * 60 * 1000;

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function createSession(
  userId: string,
  meta: RequestMeta = {},
): Promise<{ token: string; session: UserSession }> {
  const token = generateToken();
  const session = await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });
  return { token, session };
}

// One-session-per-user (codex §7): revoke every other active session.
// Returns how many sessions were terminated so callers can notify the user.
export async function revokeOtherSessions(
  userId: string,
  keepSessionId: string,
  reason: string,
): Promise<number> {
  const result = await prisma.userSession.updateMany({
    where: { userId, id: { not: keepSessionId }, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  return result.count;
}

export async function revokeSession(sessionId: string, reason: string) {
  await prisma.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
}

export async function validateSessionToken(
  token: string,
): Promise<{ user: User; session: UserSession } | null> {
  const session = await prisma.userSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    return null;
  }
  if (session.user.status !== "ACTIVE") return null;

  if (Date.now() - session.lastSeenAt.getTime() > LAST_SEEN_REFRESH_MS) {
    await prisma.userSession.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    });
  }
  const { user, ...rest } = session;
  return { user, session: rest };
}

// Reads the session cookie. Safe in server components (read-only).
export async function getCurrentSession(): Promise<{
  user: User;
  session: UserSession;
} | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return validateSessionToken(token);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}

// Cookie writes are only legal in server actions and route handlers. Route
// handlers that return their own redirect response should instead set the
// cookie directly on that response (response.cookies.set) — a store write is
// not reliably merged onto a custom response.
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}
