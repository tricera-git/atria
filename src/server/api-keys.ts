import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { generateToken, hashToken } from "@/lib/crypto";

// Tenant-scoped API keys (codex §51). The plaintext key is returned exactly
// once at creation/rotation; only its SHA-256 hash is stored.

export const API_SCOPES: { key: string; label: string }[] = [
  { key: "read:catalog", label: "Read products & SKUs" },
  { key: "read:customers", label: "Read customers" },
  { key: "read:orders", label: "Read orders" },
  { key: "write:inventory", label: "Update inventory" },
  { key: "write:pricing", label: "Update pricing" },
];

function newKey(): string {
  return `gh_live_${generateToken()}`;
}

export async function createApiKey(
  tenantId: string,
  input: { name: string; scopes: string[] },
  actorUserId: string,
): Promise<{ id: string; key: string }> {
  const name = input.name.trim();
  if (!name) throw new Error("Key name is required.");
  const scopes = input.scopes.filter((scope) =>
    API_SCOPES.some((s) => s.key === scope),
  );
  if (scopes.length === 0) throw new Error("Select at least one scope.");
  const key = newKey();
  const record = await prisma.apiKey.create({
    data: {
      tenantId,
      name,
      prefix: key.slice(0, 16),
      secretHash: hashToken(key),
      scopes,
      createdById: actorUserId,
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "api_key.created",
    entityType: "ApiKey",
    entityId: record.id,
    newValue: { name, scopes },
  });
  return { id: record.id, key };
}

export async function rotateApiKey(
  tenantId: string,
  keyId: string,
  actorUserId: string,
): Promise<{ key: string }> {
  const record = await prisma.apiKey.findFirst({
    where: { id: keyId, tenantId, revokedAt: null },
  });
  if (!record) throw new Error("API key not found.");
  const key = newKey();
  await prisma.apiKey.update({
    where: { id: record.id },
    data: { prefix: key.slice(0, 16), secretHash: hashToken(key) },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "api_key.rotated",
    entityType: "ApiKey",
    entityId: record.id,
  });
  return { key };
}

export async function revokeApiKey(
  tenantId: string,
  keyId: string,
  actorUserId: string,
): Promise<void> {
  const record = await prisma.apiKey.findFirst({
    where: { id: keyId, tenantId },
  });
  if (!record) throw new Error("API key not found.");
  await prisma.apiKey.update({
    where: { id: record.id },
    data: { revokedAt: new Date() },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "api_key.revoked",
    entityType: "ApiKey",
    entityId: record.id,
  });
}

export interface VerifiedApiKey {
  id: string;
  tenantId: string;
  scopes: string[];
}

export async function verifyApiKey(raw: string): Promise<VerifiedApiKey | null> {
  if (!raw.startsWith("gh_")) return null;
  const record = await prisma.apiKey.findUnique({
    where: { secretHash: hashToken(raw) },
  });
  if (!record || record.revokedAt) return null;
  // lastUsedAt is display metadata — update at most once a minute, without
  // blocking the request path.
  if (!record.lastUsedAt || record.lastUsedAt.getTime() < Date.now() - 60_000) {
    prisma.apiKey
      .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {});
  }
  return {
    id: record.id,
    tenantId: record.tenantId,
    scopes: Array.isArray(record.scopes) ? (record.scopes as string[]) : [],
  };
}
