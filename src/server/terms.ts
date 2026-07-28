import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import type { PolicyType } from "@/generated/prisma/client";

// All tenant policies (Terms & Conditions, Shipping, Refund, Privacy) share
// the same versioning model: publishing a new version deactivates prior
// versions of the SAME policy type. Acceptance evidence applies to TERMS only.

export const POLICY_LABELS: Record<PolicyType, string> = {
  TERMS: "Terms & Conditions",
  SHIPPING: "Shipping Policy",
  REFUND: "Refund Policy",
  PRIVACY: "Privacy Policy",
};

export const POLICY_TYPES = Object.keys(POLICY_LABELS) as PolicyType[];

export async function activePolicyVersion(tenantId: string, type: PolicyType) {
  return prisma.termsVersion.findFirst({
    where: { tenantId, type, isActive: true },
    orderBy: { version: "desc" },
  });
}

export async function listPolicyVersions(tenantId: string, type: PolicyType) {
  return prisma.termsVersion.findMany({
    where: { tenantId, type },
    orderBy: { version: "desc" },
    include: { _count: { select: { acceptances: true } } },
  });
}

export async function activeTermsVersion(tenantId: string) {
  return activePolicyVersion(tenantId, "TERMS");
}

export async function orgHasAcceptedActiveTerms(
  tenantId: string,
  customerOrgId: string,
): Promise<boolean> {
  const version = await activeTermsVersion(tenantId);
  if (!version) return true;
  const acceptance = await prisma.termsAcceptance.findFirst({
    where: { termsVersionId: version.id, customerOrgId },
  });
  return Boolean(acceptance);
}

// Records the evidence trail (codex §11). Idempotent per (version, org, user).
export async function acceptTerms(input: {
  tenantId: string;
  customerOrgId: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  const version = await activeTermsVersion(input.tenantId);
  if (!version) throw new Error("No terms are configured for this tenant.");
  await prisma.termsAcceptance.upsert({
    where: {
      termsVersionId_customerOrgId_userId: {
        termsVersionId: version.id,
        customerOrgId: input.customerOrgId,
        userId: input.userId,
      },
    },
    update: {},
    create: {
      tenantId: input.tenantId,
      termsVersionId: version.id,
      customerOrgId: input.customerOrgId,
      userId: input.userId,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  });
  await audit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    action: "terms.accepted",
    entityType: "TermsVersion",
    entityId: version.id,
    metadata: { customerOrgId: input.customerOrgId, version: version.version },
  });
}

// Publishing a new version deactivates prior versions of the same policy.
// Customers are NOT required to re-accept terms (codex §11).
export async function publishPolicyVersion(
  tenantId: string,
  type: PolicyType,
  content: string,
  actorUserId: string,
): Promise<void> {
  const trimmed = content.trim();
  if (!trimmed) throw new Error("Policy content is required.");
  await prisma.$transaction(async (tx) => {
    const latest = await tx.termsVersion.findFirst({
      where: { tenantId, type },
      orderBy: { version: "desc" },
    });
    await tx.termsVersion.updateMany({
      where: { tenantId, type },
      data: { isActive: false },
    });
    const version = await tx.termsVersion.create({
      data: {
        tenantId,
        type,
        version: (latest?.version ?? 0) + 1,
        content: trimmed,
        isActive: true,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "policy.published",
        entityType: "TermsVersion",
        entityId: version.id,
        newValue: { type, version: version.version },
      },
      tx,
    );
  });
}

export async function publishTermsVersion(
  tenantId: string,
  content: string,
  actorUserId: string,
): Promise<void> {
  return publishPolicyVersion(tenantId, "TERMS", content, actorUserId);
}
