import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { Prisma } from "@/generated/prisma/client";

// Sales commissions (design screen 18). Entries accrue when a rep-attributed
// order is paid, at the agent's per-membership rate override or the tenant
// default. Refunds put the entry on hold for review; processing a payout
// batch moves every READY entry to PAID atomically.

export async function accrueCommissionForOrder(
  tenantId: string,
  orderId: string,
): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
  });
  if (!order?.salesRepId) return;
  const existing = await prisma.commissionEntry.findUnique({
    where: { orderId },
  });
  if (existing) return; // idempotent — payment retries must not double-accrue

  const [tenant, membership] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    prisma.tenantStaffMembership.findFirst({
      where: { tenantId, userId: order.salesRepId },
    }),
  ]);
  const ratePct = membership?.commissionRatePct ?? tenant.defaultCommissionRatePct;
  const amount = order.total
    .mul(ratePct)
    .div(100)
    .toDecimalPlaces(2);

  const entry = await prisma.commissionEntry.create({
    data: {
      tenantId,
      agentUserId: order.salesRepId,
      orderId: order.id,
      orderTotal: order.total,
      ratePct,
      amount,
      status: "READY",
    },
  });
  await audit({
    tenantId,
    actorType: "SYSTEM",
    action: "commission.accrued",
    entityType: "CommissionEntry",
    entityId: entry.id,
    newValue: {
      agentUserId: order.salesRepId,
      orderNumber: order.orderNumber,
      ratePct: ratePct.toString(),
      amount: amount.toString(),
    },
  });
}

// A refund on a commissioned order pulls the entry back for review unless it
// was already paid out (then it just gets flagged in the note).
export async function holdCommissionForRefund(
  tenantId: string,
  orderId: string,
  refundAmount: string,
): Promise<void> {
  const entry = await prisma.commissionEntry.findUnique({ where: { orderId } });
  if (!entry || entry.tenantId !== tenantId) return;
  await prisma.commissionEntry.update({
    where: { id: entry.id },
    data: {
      status: entry.status === "PAID" ? "PAID" : "ON_HOLD",
      note: `Order refunded $${refundAmount} — review commission`,
    },
  });
}

export async function setCommissionStatus(
  tenantId: string,
  entryId: string,
  status: "READY" | "ON_HOLD" | "PENDING_REVIEW",
  actorUserId: string,
): Promise<void> {
  const entry = await prisma.commissionEntry.findFirst({
    where: { id: entryId, tenantId },
  });
  if (!entry) throw new Error("Commission entry not found.");
  if (entry.status === "PAID") throw new Error("Entry is already paid.");
  await prisma.commissionEntry.update({
    where: { id: entry.id },
    data: { status },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "commission.status_changed",
    entityType: "CommissionEntry",
    entityId: entry.id,
    oldValue: { status: entry.status },
    newValue: { status },
  });
}

export async function setAgentCommissionRate(
  tenantId: string,
  agentUserId: string,
  ratePct: string | null,
  actorUserId: string,
): Promise<void> {
  const membership = await prisma.tenantStaffMembership.findFirst({
    where: { tenantId, userId: agentUserId },
  });
  if (!membership) throw new Error("Staff member not found.");
  const parsed =
    ratePct === null || ratePct === ""
      ? null
      : new Prisma.Decimal(Number(ratePct).toFixed(2));
  if (parsed !== null && (parsed.lt(0) || parsed.gt(100))) {
    throw new Error("Rate must be between 0 and 100.");
  }
  await prisma.tenantStaffMembership.update({
    where: { id: membership.id },
    data: { commissionRatePct: parsed },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "commission.rate_set",
    entityType: "TenantStaffMembership",
    entityId: membership.id,
    newValue: { ratePct: parsed?.toString() ?? null },
  });
}

// Moves every READY entry into a PAID batch atomically.
export async function processPayoutBatch(
  tenantId: string,
  actorUserId: string,
): Promise<{ count: number; total: string }> {
  return prisma.$transaction(async (tx) => {
    const ready = await tx.commissionEntry.findMany({
      where: { tenantId, status: "READY" },
    });
    if (ready.length === 0) {
      throw new Error("No commissions are ready for payout.");
    }
    const total = ready.reduce(
      (sum, entry) => sum.add(entry.amount),
      new Prisma.Decimal(0),
    );
    const batch = await tx.commissionPayoutBatch.create({
      data: {
        tenantId,
        total,
        entryCount: ready.length,
        createdById: actorUserId,
      },
    });
    await tx.commissionEntry.updateMany({
      where: { id: { in: ready.map((entry) => entry.id) } },
      data: { status: "PAID", batchId: batch.id },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "commission.payout_processed",
        entityType: "CommissionPayoutBatch",
        entityId: batch.id,
        newValue: { count: ready.length, total: total.toString() },
      },
      tx,
    );
    return { count: ready.length, total: total.toFixed(2) };
  });
}
