// Phase F tests (§76): store credit issue/auto-apply/partial/no-double-spend,
// split shipments with lot assignment, cancellation restock, returns/RMA with
// partial refunds.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { createFamily, createSku, upsertLot } from "@/server/catalog";
import { setCartItem } from "@/server/cart";
import { addAddress, addPaymentMethod } from "@/server/account";
import { placeOrder } from "@/server/checkout";
import { grantStoreCredit, storeCreditBalance } from "@/server/store-credit";
import {
  completeCancellation,
  completeReturn,
  createShipment,
  decideReturn,
  markShipmentDelivered,
  requestCancellation,
  requestReturn,
} from "@/server/fulfillment";

const RUN = `pf${Date.now()}`;
let tenantId: string;
let actorId: string;
let orgId: string;
let userId: string;
let familyId: string;
let skuId: string;
let lotId: string;
let shippingId: string;
let paymentMethodId: string;

async function placeTestOrder(quantity: number) {
  await setCartItem(tenantId, orgId, userId, skuId, quantity);
  return placeOrder({
    tenantId,
    customerOrgId: orgId,
    userId,
    shippingAddressId: shippingId,
    billingAddressId: shippingId,
    paymentMethodId,
  });
}

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-staff@test.local`, name: "Fulfillment Staff" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PF", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  const buyer = await prisma.user.create({
    data: { email: `${RUN}-buyer@test.local`, name: "Buyer" },
  });
  userId = buyer.id;
  const org = await prisma.customerOrganization.create({
    data: {
      tenantId,
      legalName: "Fulfillment Org",
      status: "ACTIVE",
      memberships: { create: { userId, role: "OWNER_ADMIN" } },
    },
  });
  orgId = org.id;
  const terms = await prisma.termsVersion.create({
    data: { tenantId, version: 1, content: "Terms", isActive: true },
  });
  await prisma.termsAcceptance.create({
    data: { tenantId, termsVersionId: terms.id, customerOrgId: orgId, userId },
  });
  const family = await createFamily(tenantId, { name: "Serums" }, actorId);
  familyId = family.id;
  skuId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Serum 10ml",
        skuCode: `${RUN}-S10`,
        basePrice: "40.00",
        quantityOnHand: 500,
      },
      actorId,
    )
  ).id;
  await upsertLot(
    tenantId,
    { familyId, lotNumber: `${RUN}-LOT1`, quantity: 50 },
    actorId,
  );
  lotId = (
    await prisma.lot.findFirstOrThrow({
      where: { tenantId, lotNumber: `${RUN}-LOT1` },
    })
  ).id;
  await addAddress(
    tenantId,
    orgId,
    {
      label: "HQ",
      address1: "1 Main",
      city: "Raleigh",
      state: "NC",
      postalCode: "27601",
      isDefaultShipping: true,
      isDefaultBilling: true,
    },
    userId,
  );
  shippingId = (
    await prisma.customerAddress.findFirstOrThrow({
      where: { customerOrgId: orgId },
    })
  ).id;
  await addPaymentMethod(
    tenantId,
    orgId,
    { type: "CARD", token: "tok", label: "Card", last4: "1111" },
    userId,
  );
  paymentMethodId = (
    await prisma.paymentMethod.findFirstOrThrow({
      where: { customerOrgId: orgId },
    })
  ).id;
});

afterAll(async () => {
  await prisma.tenant.delete({ where: { id: tenantId } });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.$disconnect();
});

describe("store credit (§25)", () => {
  it("auto-applies before the payment method, partial then remainder charged", async () => {
    await grantStoreCredit({
      tenantId,
      customerOrgId: orgId,
      amount: "50.00",
      type: "MANUAL",
      note: "test grant",
      actorUserId: actorId,
    });
    const { orderId } = await placeTestOrder(2); // $80 order
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payments: true },
    });
    expect(order.creditApplied.toString()).toBe("50");
    expect(order.payments[0].amount.toString()).toBe("30");
    const balance = await storeCreditBalance(tenantId, orgId);
    expect(balance.toString()).toBe("0");
  });

  it("fully-covered orders skip the gateway charge", async () => {
    await grantStoreCredit({
      tenantId,
      customerOrgId: orgId,
      amount: "100.00",
      type: "MANUAL",
      note: "full cover",
      actorUserId: actorId,
    });
    const { orderId } = await placeTestOrder(2); // $80, credit 100
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payments: true },
    });
    expect(order.status).toBe("RECEIVED");
    expect(order.creditApplied.toString()).toBe("80");
    expect(order.payments[0].amount.toString()).toBe("0");
    expect(order.payments[0].gatewayTransactionId).toBe("store-credit");
    expect((await storeCreditBalance(tenantId, orgId)).toString()).toBe("20");
  });

  it("credit cannot be double-spent under concurrent checkouts", async () => {
    // Balance is $20; two concurrent $80 orders both want it
    const rival = await prisma.user.create({
      data: { email: `${RUN}-rival@test.local`, name: "Rival" },
    });
    await prisma.customerMembership.create({
      data: { customerOrgId: orgId, userId: rival.id, role: "PURCHASER" },
    });
    await setCartItem(tenantId, orgId, userId, skuId, 2);
    await setCartItem(tenantId, orgId, rival.id, skuId, 2);
    const results = await Promise.allSettled([
      placeOrder({
        tenantId,
        customerOrgId: orgId,
        userId,
        shippingAddressId: shippingId,
        billingAddressId: shippingId,
        paymentMethodId,
      }),
      placeOrder({
        tenantId,
        customerOrgId: orgId,
        userId: rival.id,
        shippingAddressId: shippingId,
        billingAddressId: shippingId,
        paymentMethodId,
      }),
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    // Total applied credit across both orders must equal the $20 balance
    const orders = await prisma.order.findMany({
      where: { tenantId, customerOrgId: orgId },
      orderBy: { placedAt: "desc" },
      take: 2,
    });
    const applied = orders.reduce(
      (sum, order) => sum + Number(order.creditApplied),
      0,
    );
    expect(applied).toBe(20);
    expect((await storeCreditBalance(tenantId, orgId)).toString()).toBe("0");
  });
});

describe("shipments & lots (§45, §55)", () => {
  it("split shipments: order stays RECEIVED until fully shipped, lot decrements", async () => {
    const { orderId } = await placeTestOrder(4);
    const orderItem = await prisma.orderItem.findFirstOrThrow({
      where: { orderId },
    });
    await createShipment({
      tenantId,
      orderId,
      carrier: "UPS",
      trackingNumber: "1Z-TEST",
      items: [{ orderItemId: orderItem.id, quantity: 1, lotId }],
      actorUserId: actorId,
    });
    let order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe("RECEIVED"); // partial

    await createShipment({
      tenantId,
      orderId,
      items: [{ orderItemId: orderItem.id, quantity: 3, lotId }],
      actorUserId: actorId,
    });
    order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe("SHIPPED"); // fully shipped

    const lot = await prisma.lot.findUniqueOrThrow({ where: { id: lotId } });
    expect(lot.quantity).toBe(46); // 50 - 4

    // Over-shipping the remaining zero units is rejected
    await expect(
      createShipment({
        tenantId,
        orderId,
        items: [{ orderItemId: orderItem.id, quantity: 1 }],
        actorUserId: actorId,
      }),
    ).rejects.toThrow(/remain unshipped/);

    // Delivering all shipments flips the order to DELIVERED
    const shipments = await prisma.shipment.findMany({ where: { orderId } });
    for (const shipment of shipments) {
      await markShipmentDelivered(tenantId, shipment.id, actorId);
    }
    order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe("DELIVERED");
  });

  it("rejects lots from another family", async () => {
    const otherFamily = await createFamily(tenantId, { name: "Other" }, actorId);
    await upsertLot(
      tenantId,
      { familyId: otherFamily.id, lotNumber: `${RUN}-XLOT`, quantity: 10 },
      actorId,
    );
    const wrongLot = await prisma.lot.findFirstOrThrow({
      where: { lotNumber: `${RUN}-XLOT` },
    });
    const { orderId } = await placeTestOrder(1);
    const orderItem = await prisma.orderItem.findFirstOrThrow({
      where: { orderId },
    });
    await expect(
      createShipment({
        tenantId,
        orderId,
        items: [{ orderItemId: orderItem.id, quantity: 1, lotId: wrongLot.id }],
        actorUserId: actorId,
      }),
    ).rejects.toThrow(/does not belong/);
  });
});

describe("cancellation (§57)", () => {
  it("request → complete with store credit restocks and credits", async () => {
    const before = (
      await prisma.productSKU.findUniqueOrThrow({ where: { id: skuId } })
    ).quantityOnHand;
    const { orderId } = await placeTestOrder(2); // $80 charged
    await requestCancellation({
      tenantId,
      customerOrgId: orgId,
      orderId,
      userId,
      reason: "changed my mind",
    });
    const request = await prisma.cancellationRequest.findFirstOrThrow({
      where: { orderId },
    });
    const balanceBefore = await storeCreditBalance(tenantId, orgId);
    await completeCancellation({
      tenantId,
      orderId,
      requestId: request.id,
      resolution: "STORE_CREDIT",
      actorUserId: actorId,
    });
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    expect(order.status).toBe("CANCELLED");
    const after = (
      await prisma.productSKU.findUniqueOrThrow({ where: { id: skuId } })
    ).quantityOnHand;
    expect(after).toBe(before); // restocked
    const balanceAfter = await storeCreditBalance(tenantId, orgId);
    expect(Number(balanceAfter) - Number(balanceBefore)).toBe(80);
    const updatedRequest = await prisma.cancellationRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(updatedRequest.status).toBe("COMPLETED");
  });
});

describe("returns / RMA (§56)", () => {
  it("request → approve assigns RMA → complete refunds partially", async () => {
    // Drain credit so the order charges the card fully
    const drain = await storeCreditBalance(tenantId, orgId);
    if (Number(drain) > 0) {
      await setCartItem(tenantId, orgId, userId, skuId, 2);
      await placeOrder({
        tenantId,
        customerOrgId: orgId,
        userId,
        shippingAddressId: shippingId,
        billingAddressId: shippingId,
        paymentMethodId,
      });
    }
    const { orderId } = await placeTestOrder(3); // $120 on card
    const orderItem = await prisma.orderItem.findFirstOrThrow({
      where: { orderId },
    });
    await createShipment({
      tenantId,
      orderId,
      items: [{ orderItemId: orderItem.id, quantity: 3 }],
      actorUserId: actorId,
    });
    await requestReturn({
      tenantId,
      customerOrgId: orgId,
      orderId,
      userId,
      resolution: "REFUND",
      reason: "damaged",
      items: [{ orderItemId: orderItem.id, quantity: 1 }],
    });
    const returnRequest = await prisma.return.findFirstOrThrow({
      where: { orderId },
    });
    await decideReturn({
      tenantId,
      returnId: returnRequest.id,
      approve: true,
      actorUserId: actorId,
    });
    const approved = await prisma.return.findUniqueOrThrow({
      where: { id: returnRequest.id },
    });
    expect(approved.status).toBe("APPROVED");
    expect(approved.rmaNumber).toBeGreaterThan(5000);

    await completeReturn({
      tenantId,
      returnId: returnRequest.id,
      restock: true,
      actorUserId: actorId,
    });
    const refund = await prisma.refund.findFirstOrThrow({ where: { orderId } });
    expect(refund.amount.toString()).toBe("40");
    expect(refund.status).toBe("COMPLETED");
    const payment = await prisma.payment.findFirstOrThrow({
      where: { orderId },
    });
    expect(payment.status).toBe("PARTIALLY_REFUNDED");
  });

  it("refunds cannot exceed the captured amount", async () => {
    const order = await prisma.order.findFirstOrThrow({
      where: { tenantId, status: { in: ["SHIPPED", "DELIVERED"] } },
      orderBy: { placedAt: "desc" },
    });
    const { issueRefund } = await import("@/server/fulfillment");
    await expect(
      issueRefund({
        tenantId,
        orderId: order.id,
        amount: "99999.00",
        reason: "too much",
        actorUserId: actorId,
      }),
    ).rejects.toThrow(/remains refundable/);
  });
});
