import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import { consumeForRedemption } from "@/server/loyalty";
import { lockedBalance, writeLedgerEntry } from "@/server/store-credit";
import { Prisma } from "@/generated/prisma/client";
import type { RewardKind } from "@/generated/prisma/client";

// Loyalty reward catalog (design screen 17). STORE_CREDIT rewards convert
// points into store credit immediately (both ledgers move under the customer
// org row lock); other kinds create a redemption request that staff fulfill.

export async function saveReward(
  tenantId: string,
  input: {
    name: string;
    description?: string;
    pointsCost: number;
    kind: RewardKind;
    creditValue?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.name.trim()) throw new Error("Reward name is required.");
  if (!Number.isInteger(input.pointsCost) || input.pointsCost <= 0) {
    throw new Error("Points cost must be a positive whole number.");
  }
  if (input.kind === "STORE_CREDIT") {
    const value = Number(input.creditValue);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error("Store-credit rewards need a positive dollar value.");
    }
  }
  const reward = await prisma.loyaltyReward.create({
    data: {
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      pointsCost: input.pointsCost,
      kind: input.kind,
      creditValue:
        input.kind === "STORE_CREDIT"
          ? new Prisma.Decimal(Number(input.creditValue).toFixed(2))
          : null,
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "loyalty.reward_created",
    entityType: "LoyaltyReward",
    entityId: reward.id,
    newValue: { name: reward.name, pointsCost: reward.pointsCost, kind: reward.kind },
  });
}

export async function setRewardActive(
  tenantId: string,
  rewardId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  await prisma.loyaltyReward.update({
    where: { id: rewardId, tenantId },
    data: { isActive },
  });
  await audit({
    tenantId,
    actorUserId,
    action: isActive ? "loyalty.reward_enabled" : "loyalty.reward_disabled",
    entityType: "LoyaltyReward",
    entityId: rewardId,
  });
}

// Customer redeems a reward: consumes exactly pointsCost via the FIFO ledger
// (rolls back if the balance is short) and either grants credit or opens a
// fulfillment request.
export async function redeemReward(
  tenantId: string,
  customerOrgId: string,
  rewardId: string,
  userId: string,
): Promise<{ kind: RewardKind; name: string }> {
  const reward = await prisma.loyaltyReward.findFirst({
    where: { id: rewardId, tenantId, isActive: true },
  });
  if (!reward) throw new Error("Reward not found.");
  const pointsCost = new Prisma.Decimal(reward.pointsCost);

  await prisma.$transaction(async (tx) => {
    // Org row lock serializes against checkout redemption and credit grants
    const creditBalance = await lockedBalance(tx, tenantId, customerOrgId);
    const consumed = await consumeForRedemption(tx, {
      tenantId,
      customerOrgId,
      orderId: null,
      requestedPoints: pointsCost,
      // Cap chosen so exactly pointsCost can be consumed (rate cancels out)
      redemptionRate: new Prisma.Decimal(1),
      maxDiscount: pointsCost,
    });
    if (!consumed.points.equals(pointsCost)) {
      throw new Error(
        `Not enough points — this reward costs ${reward.pointsCost}.`,
      );
    }
    await tx.loyaltyLedger.update({
      where: { id: consumed.redeemEntryId! },
      data: { note: `Redeemed reward: ${reward.name}` },
    });
    if (reward.kind === "STORE_CREDIT" && reward.creditValue) {
      await writeLedgerEntry(tx, {
        tenantId,
        customerOrgId,
        amount: reward.creditValue,
        type: "MANUAL",
        actorUserId: userId,
        note: `Loyalty reward: ${reward.name}`,
        balanceBefore: creditBalance,
      });
    }
    await tx.loyaltyRewardRedemption.create({
      data: {
        tenantId,
        rewardId: reward.id,
        customerOrgId,
        userId,
        points: reward.pointsCost,
        status: reward.kind === "STORE_CREDIT" ? "FULFILLED" : "REQUESTED",
        fulfilledAt: reward.kind === "STORE_CREDIT" ? new Date() : null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId: userId,
        action: "loyalty.reward_redeemed",
        entityType: "LoyaltyReward",
        entityId: reward.id,
        metadata: { customerOrgId, points: reward.pointsCost, kind: reward.kind },
      },
      tx,
    );
  });

  await emitEvent(tenantId, "loyalty.redeemed", {
    customerOrgId,
    points: reward.pointsCost,
    reward: reward.name,
    kind: reward.kind,
  });
  if (reward.kind === "STORE_CREDIT" && reward.creditValue) {
    await emitEvent(tenantId, "store_credit.created", {
      customerOrgId,
      amount: Number(reward.creditValue),
      creditType: "MANUAL",
      source: "loyalty_reward",
    });
  }
  return { kind: reward.kind, name: reward.name };
}

export async function fulfillRedemption(
  tenantId: string,
  redemptionId: string,
  actorUserId: string,
): Promise<void> {
  const redemption = await prisma.loyaltyRewardRedemption.findFirst({
    where: { id: redemptionId, tenantId, status: "REQUESTED" },
  });
  if (!redemption) throw new Error("Redemption not found.");
  await prisma.loyaltyRewardRedemption.update({
    where: { id: redemption.id },
    data: { status: "FULFILLED", fulfilledAt: new Date() },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "loyalty.redemption_fulfilled",
    entityType: "LoyaltyRewardRedemption",
    entityId: redemption.id,
  });
}
