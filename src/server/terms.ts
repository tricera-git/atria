import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";

export async function activeTermsVersion(tenantId: string) {
  return prisma.termsVersion.findFirst({
    where: { tenantId, isActive: true },
    orderBy: { version: "desc" },
  });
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

// Publishing a new version deactivates prior versions. Customers are NOT
// required to re-accept (codex §11).
export async function publishTermsVersion(
  tenantId: string,
  content: string,
  actorUserId: string,
): Promise<void> {
  const trimmed = content.trim();
  if (!trimmed) throw new Error("Terms content is required.");
  await prisma.$transaction(async (tx) => {
    const latest = await tx.termsVersion.findFirst({
      where: { tenantId },
      orderBy: { version: "desc" },
    });
    await tx.termsVersion.updateMany({
      where: { tenantId },
      data: { isActive: false },
    });
    const version = await tx.termsVersion.create({
      data: {
        tenantId,
        version: (latest?.version ?? 0) + 1,
        content: trimmed,
        isActive: true,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "terms.published",
        entityType: "TermsVersion",
        entityId: version.id,
        newValue: { version: version.version },
      },
      tx,
    );
  });
}
