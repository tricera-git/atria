// Commissions (design screen 18): accrual on rep-attributed orders with rate
// override fallback, idempotency, refund hold, and payout batching.
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import {
  accrueCommissionForOrder,
  holdCommissionForRefund,
  processPayoutBatch,
  setAgentCommissionRate,
} from "@/server/commissions";

const RUN = `cm${Date.now()}`;
let tenantId: string;
let actorId: string;
let repId: string;
let orgId: string;

async function makeOrder(orderNumber: number, total: string, withRep = true) {
  return prisma.order.create({
    data: {
      tenantId,
      orderNumber,
      customerOrgId: orgId,
      placedByUserId: repId,
      status: "RECEIVED",
      subtotal: total,
      total,
      shippingAddress: {},
      billingAddress: {},
      salesRepId: withRep ? repId : null,
    },
  });
}

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Comm Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "Comm T", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  const rep = await prisma.user.create({
    data: { email: `${RUN}-rep@test.local`, name: "Rep Rachel" },
  });
  repId = rep.id;
  const role = await prisma.staffRole.findFirstOrThrow({
    where: { tenantId },
  });
  await prisma.tenantStaffMembership.create({
    data: { tenantId, userId: repId, roleId: role.id },
  });
  const org = await prisma.customerOrganization.create({
    data: { tenantId, legalName: "Comm Org", status: "ACTIVE" },
  });
  orgId = org.id;
});

describe("commissions", () => {
  it("accrues at the tenant default, idempotently, and skips rep-less orders", async () => {
    const order = await makeOrder(9001, "200.00");
    await accrueCommissionForOrder(tenantId, order.id);
    await accrueCommissionForOrder(tenantId, order.id); // retry must not double
    const entries = await prisma.commissionEntry.findMany({
      where: { tenantId },
    });
    expect(entries).toHaveLength(1);
    expect(Number(entries[0].amount)).toBe(10); // 5% default of $200
    expect(entries[0].status).toBe("READY");

    const norep = await makeOrder(9002, "100.00", false);
    await accrueCommissionForOrder(tenantId, norep.id);
    expect(await prisma.commissionEntry.count({ where: { tenantId } })).toBe(1);
  });

  it("uses the agent rate override when set", async () => {
    await setAgentCommissionRate(tenantId, repId, "7.5", actorId);
    const order = await makeOrder(9003, "100.00");
    await accrueCommissionForOrder(tenantId, order.id);
    const entry = await prisma.commissionEntry.findUniqueOrThrow({
      where: { orderId: order.id },
    });
    expect(Number(entry.ratePct)).toBe(7.5);
    expect(Number(entry.amount)).toBe(7.5);
  });

  it("puts unpaid entries on hold when the order is refunded", async () => {
    const order = await makeOrder(9004, "50.00");
    await accrueCommissionForOrder(tenantId, order.id);
    await holdCommissionForRefund(tenantId, order.id, "50.00");
    const entry = await prisma.commissionEntry.findUniqueOrThrow({
      where: { orderId: order.id },
    });
    expect(entry.status).toBe("ON_HOLD");
    expect(entry.note).toContain("refunded");
  });

  it("processes READY entries into a PAID batch, leaving holds behind", async () => {
    const result = await processPayoutBatch(tenantId, actorId);
    expect(result.count).toBe(2); // 9001 + 9003; 9004 is on hold
    expect(result.total).toBe("17.50");
    const statuses = await prisma.commissionEntry.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
    });
    expect(statuses.map((entry) => entry.status)).toEqual([
      "PAID",
      "PAID",
      "ON_HOLD",
    ]);
    await expect(processPayoutBatch(tenantId, actorId)).rejects.toThrow(
      /No commissions/,
    );
  });
});
