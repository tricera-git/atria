import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import type { PricedLine } from "@/server/pricing";

// Loyalty (codex §35): ledger-based. EARN entries carry `remaining` and a
// per-event 12-month expiry; redemptions consume EARN rows FIFO and record
// exactly what they consumed so failures/refunds reverse precisely. All
// mutations run inside the caller's transaction while the customer-org row
// lock (shared with store credit) is held — no double-redeem.

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type TxClient = Prisma.TransactionClient;

const EARN_EXPIRY_MS = 365 * 24 * 60 * 60 * 1000; // 12 months per event

export async function getLoyaltyConfig(tenantId: string) {
  return (
    (await prisma.loyaltyConfig.findUnique({ where: { tenantId } })) ?? {
      tenantId,
      enabled: true,
      pointsPerDollar: new D(1),
      redemptionRate: new D(0.01),
    }
  );
}

export async function loyaltyBalance(
  tenantId: string,
  customerOrgId: string,
): Promise<Dec> {
  const aggregate = await prisma.loyaltyLedger.aggregate({
    where: {
      tenantId,
      customerOrgId,
      type: "EARN",
      expiresAt: { gt: new Date() },
    },
    _sum: { remaining: true },
  });
  return aggregate._sum.remaining ?? new D(0);
}

interface AcceleratorInfo {
  multiplier: Dec;
  skuId: string | null;
  familyId: string | null;
}

export async function activeAccelerators(
  tenantId: string,
  at: Date = new Date(),
): Promise<AcceleratorInfo[]> {
  const rows = await prisma.loyaltyAccelerator.findMany({
    where: {
      tenantId,
      isActive: true,
      OR: [{ startsAt: null }, { startsAt: { lte: at } }],
      AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: at } }] }],
    },
  });
  return rows;
}

// Points for an order's priced lines: lineTotal × pointsPerDollar × best
// matching accelerator, minus base-rate points on the loyalty discount itself
// (you don't earn on the part you paid with points).
export function computeEarnPoints(input: {
  lines: (PricedLine & { familyId?: string | null })[];
  pointsPerDollar: Dec;
  loyaltyDiscount: Dec;
  accelerators: AcceleratorInfo[];
}): Dec {
  let points = new D(0);
  for (const line of input.lines) {
    let multiplier = new D(1);
    for (const accelerator of input.accelerators) {
      const matches =
        (accelerator.skuId && accelerator.skuId === line.skuId) ||
        (accelerator.familyId && accelerator.familyId === line.familyId);
      if (matches && accelerator.multiplier.gt(multiplier)) {
        multiplier = accelerator.multiplier;
      }
    }
    points = points.add(
      new D(line.lineTotal).mul(input.pointsPerDollar).mul(multiplier),
    );
  }
  points = points.sub(input.loyaltyDiscount.mul(input.pointsPerDollar));
  return Prisma.Decimal.max(points.toDecimalPlaces(2), new D(0));
}

// Writes the EARN entry (call in TX2 after payment success).
export async function recordEarn(
  tx: TxClient,
  input: {
    tenantId: string;
    customerOrgId: string;
    orderId: string;
    orderNumber: number;
    points: Dec;
  },
): Promise<void> {
  if (input.points.lte(0)) return;
  await tx.loyaltyLedger.create({
    data: {
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      type: "EARN",
      points: input.points,
      remaining: input.points,
      expiresAt: new Date(Date.now() + EARN_EXPIRY_MS),
      orderId: input.orderId,
      note: `Earned on order #${input.orderNumber}`,
    },
  });
}

// FIFO redemption inside TX1 (org row lock held by the caller). Returns the
// dollar discount granted.
export async function consumeForRedemption(
  tx: TxClient,
  input: {
    tenantId: string;
    customerOrgId: string;
    // Linked after the order row exists (same transaction)
    orderId: string | null;
    requestedPoints: Dec;
    redemptionRate: Dec;
    maxDiscount: Dec;
  },
): Promise<{ points: Dec; discount: Dec; redeemEntryId: string | null }> {
  if (input.requestedPoints.lte(0)) {
    return { points: new D(0), discount: new D(0), redeemEntryId: null };
  }
  const earnRows = await tx.loyaltyLedger.findMany({
    where: {
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      type: "EARN",
      expiresAt: { gt: new Date() },
      remaining: { gt: 0 },
    },
    orderBy: { createdAt: "asc" },
  });
  const available = earnRows.reduce(
    (sum, row) => sum.add(row.remaining ?? new D(0)),
    new D(0),
  );
  // Cap points so the discount never exceeds the order total
  const maxPointsForOrder = input.maxDiscount
    .div(input.redemptionRate)
    .toDecimalPlaces(2);
  let toConsume = Prisma.Decimal.min(
    input.requestedPoints,
    available,
    maxPointsForOrder,
  );
  if (toConsume.lte(0)) {
    return { points: new D(0), discount: new D(0), redeemEntryId: null };
  }
  const totalPoints = toConsume;

  const consumption: { earnId: string; points: string }[] = [];
  for (const row of earnRows) {
    if (toConsume.lte(0)) break;
    const take = Prisma.Decimal.min(row.remaining ?? new D(0), toConsume);
    if (take.lte(0)) continue;
    await tx.loyaltyLedger.update({
      where: { id: row.id },
      data: { remaining: (row.remaining ?? new D(0)).sub(take) },
    });
    consumption.push({ earnId: row.id, points: take.toString() });
    toConsume = toConsume.sub(take);
  }

  const discount = totalPoints.mul(input.redemptionRate).toDecimalPlaces(2);
  const redeemEntry = await tx.loyaltyLedger.create({
    data: {
      tenantId: input.tenantId,
      customerOrgId: input.customerOrgId,
      type: "REDEEM",
      points: totalPoints.neg(),
      orderId: input.orderId,
      consumption,
      note: `Redeemed for $${discount.toFixed(2)} discount`,
    },
  });
  return { points: totalPoints, discount, redeemEntryId: redeemEntry.id };
}

// Restores a redemption exactly (payment failure), using the recorded
// consumption.
export async function restoreRedemption(
  tx: TxClient,
  tenantId: string,
  orderId: string,
): Promise<void> {
  const redeemRow = await tx.loyaltyLedger.findFirst({
    where: { tenantId, orderId, type: "REDEEM" },
    orderBy: { createdAt: "desc" },
  });
  if (!redeemRow) return;
  const consumption = (redeemRow.consumption ?? []) as {
    earnId: string;
    points: string;
  }[];
  for (const entry of consumption) {
    await tx.loyaltyLedger.update({
      where: { id: entry.earnId },
      data: { remaining: { increment: new D(entry.points) } },
    });
  }
  await tx.loyaltyLedger.create({
    data: {
      tenantId,
      customerOrgId: redeemRow.customerOrgId,
      type: "REVERSAL",
      points: redeemRow.points.neg(),
      orderId,
      note: "Redemption restored — payment failed",
    },
  });
}

// Refunds reverse associated earned points (§35): claws back up to the
// points earned for the refunded dollars, limited by what's still remaining
// on the order's EARN entry.
export async function reverseEarnForRefund(input: {
  tenantId: string;
  orderId: string;
  refundedAmount: Dec;
}): Promise<void> {
  const config = await getLoyaltyConfig(input.tenantId);
  if (!config.enabled) return;
  await prisma.$transaction(async (tx) => {
    const earnRow = await tx.loyaltyLedger.findFirst({
      where: { tenantId: input.tenantId, orderId: input.orderId, type: "EARN" },
    });
    if (!earnRow || (earnRow.remaining ?? new D(0)).lte(0)) return;
    const clawback = Prisma.Decimal.min(
      input.refundedAmount.mul(config.pointsPerDollar).toDecimalPlaces(2),
      earnRow.remaining ?? new D(0),
    );
    if (clawback.lte(0)) return;
    await tx.loyaltyLedger.update({
      where: { id: earnRow.id },
      data: { remaining: (earnRow.remaining ?? new D(0)).sub(clawback) },
    });
    await tx.loyaltyLedger.create({
      data: {
        tenantId: input.tenantId,
        customerOrgId: earnRow.customerOrgId,
        type: "REVERSAL",
        points: clawback.neg(),
        orderId: input.orderId,
        note: "Points reversed for refund",
      },
    });
  });
}

// Per-event expiry (§35): writes EXPIRY rows for lapsed EARN remainders.
// Invoked lazily from the loyalty admin screen; a worker takes over in
// Phase H.
export async function expireLoyaltyPoints(tenantId: string): Promise<number> {
  const lapsed = await prisma.loyaltyLedger.findMany({
    where: {
      tenantId,
      type: "EARN",
      expiresAt: { lte: new Date() },
      remaining: { gt: 0 },
    },
  });
  for (const row of lapsed) {
    await prisma.$transaction(async (tx) => {
      const fresh = await tx.loyaltyLedger.findUnique({ where: { id: row.id } });
      if (!fresh || (fresh.remaining ?? new D(0)).lte(0)) return;
      const expiring = fresh.remaining ?? new D(0);
      await tx.loyaltyLedger.update({
        where: { id: fresh.id },
        data: { remaining: new D(0) },
      });
      await tx.loyaltyLedger.create({
        data: {
          tenantId,
          customerOrgId: fresh.customerOrgId,
          type: "EXPIRY",
          points: expiring.neg(),
          orderId: fresh.orderId,
          note: "Points expired (12 months after earning)",
        },
      });
    });
  }
  return lapsed.length;
}

// ─── Admin config ────────────────────────────────────────────────────────────

export async function updateLoyaltyConfig(
  tenantId: string,
  input: { enabled: boolean; pointsPerDollar: string; redemptionRate: string },
  actorUserId: string,
): Promise<void> {
  const pointsPerDollar = new D(Number(input.pointsPerDollar).toFixed(2));
  const redemptionRate = new D(Number(input.redemptionRate).toFixed(4));
  if (pointsPerDollar.lt(0) || redemptionRate.lt(0)) {
    throw new Error("Loyalty rates must be non-negative.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.loyaltyConfig.upsert({
      where: { tenantId },
      update: { enabled: input.enabled, pointsPerDollar, redemptionRate },
      create: { tenantId, enabled: input.enabled, pointsPerDollar, redemptionRate },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "loyalty.config_updated",
        entityType: "LoyaltyConfig",
        entityId: tenantId,
        newValue: {
          enabled: input.enabled,
          pointsPerDollar: pointsPerDollar.toString(),
          redemptionRate: redemptionRate.toString(),
        },
      },
      tx,
    );
  });
}

export async function createAccelerator(
  tenantId: string,
  input: {
    name: string;
    multiplier: string;
    skuId?: string;
    familyId?: string;
    startsAt?: string;
    endsAt?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.name.trim()) throw new Error("Name is required.");
  const multiplier = new D(Number(input.multiplier).toFixed(2));
  if (multiplier.lte(1)) throw new Error("Multiplier must be greater than 1.");
  if (!input.skuId && !input.familyId) {
    throw new Error("Target a SKU or a family.");
  }
  await prisma.$transaction(async (tx) => {
    const accelerator = await tx.loyaltyAccelerator.create({
      data: {
        tenantId,
        name: input.name.trim(),
        multiplier,
        skuId: input.skuId || null,
        familyId: input.familyId || null,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "loyalty.accelerator_created",
        entityType: "LoyaltyAccelerator",
        entityId: accelerator.id,
        newValue: { name: input.name, multiplier: multiplier.toString() },
      },
      tx,
    );
  });
}

export async function setAcceleratorActive(
  tenantId: string,
  acceleratorId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const accelerator = await tx.loyaltyAccelerator.findFirst({
      where: { id: acceleratorId, tenantId },
    });
    if (!accelerator) throw new Error("Accelerator not found.");
    await tx.loyaltyAccelerator.update({
      where: { id: accelerator.id },
      data: { isActive },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: isActive
          ? "loyalty.accelerator_enabled"
          : "loyalty.accelerator_disabled",
        entityType: "LoyaltyAccelerator",
        entityId: accelerator.id,
      },
      tx,
    );
  });
}
