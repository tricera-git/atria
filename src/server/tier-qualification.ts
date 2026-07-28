import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import { Prisma } from "@/generated/prisma/client";

// Spend-based tier automation (codex §21.2): advancement and downgrade happen
// immediately once qualification criteria are met, driven by paid-order spend.
// Organizations in MANUAL_OVERRIDE keep their assigned tier while metrics
// continue to be computed (§21.1).

const PAID_STATUSES = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

export async function orgSpend(
  tenantId: string,
  customerOrgId: string,
  trailingMonths?: number | null,
): Promise<Prisma.Decimal> {
  const since = trailingMonths
    ? new Date(Date.now() - trailingMonths * 30 * 24 * 60 * 60 * 1000)
    : undefined;
  const aggregate = await prisma.order.aggregate({
    where: {
      tenantId,
      customerOrgId,
      status: { in: [...PAID_STATUSES] },
      ...(since ? { placedAt: { gte: since } } : {}),
    },
    _sum: { total: true },
  });
  return aggregate._sum.total ?? new Prisma.Decimal(0);
}

// Recalculates and applies the qualified tier. Returns the new tier id (or
// null) when a change occurred.
export async function recalculateTier(
  tenantId: string,
  customerOrgId: string,
): Promise<string | null | undefined> {
  const org = await prisma.customerOrganization.findFirst({
    where: { id: customerOrgId, tenantId },
    include: { tier: true },
  });
  if (!org || org.tierMode === "MANUAL_OVERRIDE") return undefined;

  const tiers = await prisma.tier.findMany({
    where: { tenantId, minSpend: { not: null } },
    orderBy: { rank: "desc" },
  });
  let qualifiedTierId: string | null = null;
  for (const tier of tiers) {
    const spend = await orgSpend(
      tenantId,
      customerOrgId,
      tier.spendBasis === "TRAILING_MONTHS" ? tier.trailingMonths : null,
    );
    if (tier.minSpend && spend.gte(tier.minSpend)) {
      qualifiedTierId = tier.id;
      break;
    }
  }
  if (qualifiedTierId === org.tierId) return undefined;

  await prisma.$transaction(async (tx) => {
    await tx.customerOrganization.update({
      where: { id: org.id },
      data: { tierId: qualifiedTierId },
    });
    await audit(
      {
        tenantId,
        actorType: "SYSTEM",
        action: "customer.tier_changed",
        entityType: "CustomerOrganization",
        entityId: org.id,
        oldValue: { tier: org.tier?.name ?? null },
        newValue: { tierId: qualifiedTierId },
        metadata: { trigger: "spend_qualification" },
      },
      tx,
    );
  });
  const newTier = qualifiedTierId
    ? tiers.find((tier) => tier.id === qualifiedTierId)
    : null;
  await emitEvent(tenantId, "customer.tier_changed", {
    customerOrgId,
    fromTier: org.tier?.name ?? null,
    toTier: newTier?.name ?? null,
    source: "spend_qualification",
  });
  return qualifiedTierId;
}
