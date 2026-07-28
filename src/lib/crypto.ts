import { createHash, randomBytes } from "node:crypto";

// Opaque tokens (sessions, magic links, invitations) are 256-bit random values.
// Only their SHA-256 hash is persisted, so a database leak cannot be replayed.
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
