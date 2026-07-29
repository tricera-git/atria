// Loyalty reward catalog (design screen 17): exact-cost FIFO redemption,
// store-credit conversion, insufficient-balance rollback, and fulfillment
// requests for non-credit rewards.
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { redeemReward, saveReward } from "@/server/loyalty-rewards";
import { storeCreditBalance } from "@/server/store-credit";
import { loyaltyBalance } from "@/server/loyalty";

const RUN = `lr${Date.now()}`;
let tenantId: string;
let actorId: string;
let orgId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Rewards Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "LR T", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  const org = await prisma.customerOrganization.create({
    data: { tenantId, legalName: "Rewards Org", status: "ACTIVE" },
  });
  orgId = org.id;
  // 150 points on the books
  await prisma.loyaltyLedger.create({
    data: {
      tenantId,
      customerOrgId: orgId,
      type: "EARN",
      points: 150,
      remaining: 150,
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    },
  });
});

describe("loyalty rewards", () => {
  it("validates reward input", async () => {
    await expect(
      saveReward(
        tenantId,
        { name: "Bad", pointsCost: 0, kind: "STORE_CREDIT", creditValue: "5" },
        actorId,
      ),
    ).rejects.toThrow(/positive whole number/);
    await expect(
      saveReward(
        tenantId,
        { name: "Bad", pointsCost: 10, kind: "STORE_CREDIT" },
        actorId,
      ),
    ).rejects.toThrow(/dollar value/);
  });

  it("redeems a store-credit reward: points down, credit up, FULFILLED", async () => {
    await saveReward(
      tenantId,
      { name: "$5 credit", pointsCost: 100, kind: "STORE_CREDIT", creditValue: "5.00" },
      actorId,
    );
    const reward = await prisma.loyaltyReward.findFirstOrThrow({
      where: { tenantId, name: "$5 credit" },
    });
    const result = await redeemReward(tenantId, orgId, reward.id, actorId);
    expect(result.kind).toBe("STORE_CREDIT");
    expect(Number(await loyaltyBalance(tenantId, orgId))).toBe(50);
    expect(Number(await storeCreditBalance(tenantId, orgId))).toBe(5);
    const redemption = await prisma.loyaltyRewardRedemption.findFirstOrThrow({
      where: { tenantId, rewardId: reward.id },
    });
    expect(redemption.status).toBe("FULFILLED");
  });

  it("rolls back entirely when the balance is short", async () => {
    const reward = await prisma.loyaltyReward.findFirstOrThrow({
      where: { tenantId, name: "$5 credit" },
    });
    await expect(redeemReward(tenantId, orgId, reward.id, actorId)).rejects.toThrow(
      /Not enough points/,
    );
    // 50 points and $5 credit unchanged — no partial consumption
    expect(Number(await loyaltyBalance(tenantId, orgId))).toBe(50);
    expect(Number(await storeCreditBalance(tenantId, orgId))).toBe(5);
  });

  it("creates a REQUESTED redemption for non-credit rewards", async () => {
    await saveReward(
      tenantId,
      { name: "Sample pack", pointsCost: 25, kind: "CUSTOM" },
      actorId,
    );
    const reward = await prisma.loyaltyReward.findFirstOrThrow({
      where: { tenantId, name: "Sample pack" },
    });
    await redeemReward(tenantId, orgId, reward.id, actorId);
    expect(Number(await loyaltyBalance(tenantId, orgId))).toBe(25);
    const redemption = await prisma.loyaltyRewardRedemption.findFirstOrThrow({
      where: { tenantId, rewardId: reward.id },
    });
    expect(redemption.status).toBe("REQUESTED");
  });
});
