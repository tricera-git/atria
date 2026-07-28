// Phase G tests (§76): loyalty award/accelerator/redemption/reversal/expiry,
// quotes at current prices, rep order attribution + approval modes,
// complementary eligibility, tax exemption lifecycle.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { createTenant } from "@/server/tenants";
import { createFamily, createSku, addRestriction } from "@/server/catalog";
import { setCartItem } from "@/server/cart";
import { addAddress, addPaymentMethod } from "@/server/account";
import { placeOrder } from "@/server/checkout";
import {
  expireLoyaltyPoints,
  loyaltyBalance,
} from "@/server/loyalty";
import { issueRefund } from "@/server/fulfillment";
import { createQuote, acceptQuote } from "@/server/quotes";
import { complementaryFamilies } from "@/server/catalog-eligibility";
import {
  isTaxExempt,
  reviewTaxCertificate,
  submitTaxCertificate,
} from "@/server/tax-exemption";
import { customerHealth } from "@/server/customer-health";

const RUN = `pg${Date.now()}`;
let tenantId: string;
let actorId: string;
let orgId: string;
let userId: string;
let familyId: string;
let otherFamilyId: string;
let skuId: string; // $50, in 2x accelerator family
let plainSkuId: string; // $30, no accelerator
let shippingId: string;
let paymentMethodId: string;

async function order(items: { skuId: string; quantity: number }[], extra: Record<string, unknown> = {}) {
  for (const item of items) {
    await setCartItem(tenantId, orgId, userId, item.skuId, item.quantity);
  }
  return placeOrder({
    tenantId,
    customerOrgId: orgId,
    userId,
    shippingAddressId: shippingId,
    billingAddressId: shippingId,
    paymentMethodId,
    ...extra,
  });
}

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-staff@test.local`, name: "Growth Staff" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PG", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  const buyer = await prisma.user.create({
    data: { email: `${RUN}-buyer@test.local`, name: "Buyer" },
  });
  userId = buyer.id;
  const org = await prisma.customerOrganization.create({
    data: {
      tenantId,
      legalName: "Growth Org",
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
  const family = await createFamily(tenantId, { name: "Boost" }, actorId);
  familyId = family.id;
  const other = await createFamily(tenantId, { name: "Sidekick" }, actorId);
  otherFamilyId = other.id;
  skuId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Boost 10ml",
        skuCode: `${RUN}-B10`,
        basePrice: "50.00",
        quantityOnHand: 500,
      },
      actorId,
    )
  ).id;
  plainSkuId = (
    await createSku(
      tenantId,
      {
        familyId: otherFamilyId,
        name: "Sidekick 5ml",
        skuCode: `${RUN}-S5`,
        basePrice: "30.00",
        quantityOnHand: 500,
      },
      actorId,
    )
  ).id;
  // 2x accelerator on the Boost family
  await prisma.loyaltyAccelerator.create({
    data: {
      tenantId,
      name: "2x Boost",
      multiplier: "2.00",
      familyId,
    },
  });
  // Complementary: Boost → Sidekick
  await prisma.complementaryProduct.create({
    data: { tenantId, familyId, recommendedFamilyId: otherFamilyId },
  });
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
    { type: "CARD", token: "tok", label: "Card", last4: "2222" },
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

describe("loyalty (§35)", () => {
  it("earns points on paid orders with the accelerator multiplier", async () => {
    // 2 × $50 Boost (2x) + 1 × $30 Sidekick (1x) = 200 + 30 = 230 points
    await order([
      { skuId, quantity: 2 },
      { skuId: plainSkuId, quantity: 1 },
    ]);
    const balance = await loyaltyBalance(tenantId, orgId);
    expect(balance.toString()).toBe("230");
  });

  it("redeems FIFO at checkout, capped by balance, and discounts the order", async () => {
    // Redeem 200 points → $2.00 off at the default 0.01 rate
    const { orderId } = await order([{ skuId: plainSkuId, quantity: 1 }], {
      redeemPoints: 200,
    });
    const placed = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { payments: true },
    });
    expect(placed.loyaltyPointsRedeemed.toString()).toBe("200");
    expect(placed.loyaltyDiscount.toString()).toBe("2");
    expect(placed.total.toString()).toBe("28"); // 30 - 2
    expect(placed.payments[0].amount.toString()).toBe("28");
    // Balance: 230 - 200 redeemed + earn on this order (30 - 2 = 28 pts)
    const balance = await loyaltyBalance(tenantId, orgId);
    expect(balance.toString()).toBe("58");
  });

  it("cannot redeem more points than the balance", async () => {
    const { orderId } = await order([{ skuId: plainSkuId, quantity: 1 }], {
      redeemPoints: 99999,
    });
    const placed = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    // Only the 58 available points were consumed
    expect(Number(placed.loyaltyPointsRedeemed)).toBeCloseTo(58);
  });

  it("refunds reverse earned points (§35)", async () => {
    const { orderId } = await order([{ skuId: plainSkuId, quantity: 2 }]); // $60 → 60 pts
    const before = await loyaltyBalance(tenantId, orgId);
    await issueRefund({
      tenantId,
      orderId,
      amount: "30.00",
      reason: "partial refund",
      actorUserId: actorId,
    });
    const after = await loyaltyBalance(tenantId, orgId);
    expect(Number(before) - Number(after)).toBe(30); // 30 pts clawed back
  });

  it("points expire per earning event after 12 months", async () => {
    const before = await loyaltyBalance(tenantId, orgId);
    // Age one earn entry past expiry
    const earn = await prisma.loyaltyLedger.findFirstOrThrow({
      where: { tenantId, customerOrgId: orgId, type: "EARN", remaining: { gt: 0 } },
      orderBy: { createdAt: "asc" },
    });
    await prisma.loyaltyLedger.update({
      where: { id: earn.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expireLoyaltyPoints(tenantId);
    const after = await loyaltyBalance(tenantId, orgId);
    expect(Number(before) - Number(after)).toBeCloseTo(
      Number(earn.remaining),
    );
    const expiry = await prisma.loyaltyLedger.findFirst({
      where: { tenantId, customerOrgId: orgId, type: "EXPIRY" },
    });
    expect(expiry).not.toBeNull();
  });
});

describe("quotes (§30)", () => {
  it("loads into the cart at CURRENT prices and checks out", async () => {
    const { id: quoteId } = await createQuote({
      tenantId,
      customerOrgId: orgId,
      createdById: actorId,
      message: "Restock",
      items: [{ skuId: plainSkuId, quantity: 3 }],
      baseUrl: "http://test.localhost",
    });
    // Price changes after the quote was prepared
    await prisma.productSKU.update({
      where: { id: plainSkuId },
      data: { basePrice: "35.00" },
    });
    const skipped = await acceptQuote({
      tenantId,
      customerOrgId: orgId,
      quoteId,
      userId,
    });
    expect(skipped).toHaveLength(0);
    const placed = await placeOrder({
      tenantId,
      customerOrgId: orgId,
      userId,
      shippingAddressId: shippingId,
      billingAddressId: shippingId,
      paymentMethodId,
    });
    const orderRow = await prisma.order.findUniqueOrThrow({
      where: { id: placed.orderId },
      include: { items: true },
    });
    expect(orderRow.items[0].unitPrice.toString()).toBe("35"); // current, not quoted
    await prisma.productSKU.update({
      where: { id: plainSkuId },
      data: { basePrice: "30.00" },
    });
    const quote = await prisma.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(quote.status).toBe("ACCEPTED");
  });
});

describe("sales rep orders (§31–33)", () => {
  it("AUTOMATIC mode: rep-entered order carries attribution", async () => {
    await prisma.customerOrganization.update({
      where: { id: orgId },
      data: { assignedSalesRepId: actorId, repOrderApproval: "AUTOMATIC" },
    });
    await setCartItem(tenantId, orgId, actorId, plainSkuId, 1);
    const placed = await placeOrder({
      tenantId,
      customerOrgId: orgId,
      userId: actorId,
      shippingAddressId: shippingId,
      billingAddressId: shippingId,
      paymentMethodId,
      repUserId: actorId,
    });
    const orderRow = await prisma.order.findUniqueOrThrow({
      where: { id: placed.orderId },
    });
    expect(orderRow.repEntered).toBe(true);
    expect(orderRow.salesRepId).toBe(actorId);
    expect(orderRow.placedByUserId).toBe(actorId); // actual staff actor (§31)
  });

  it("customer-originated orders attribute to the assigned rep", async () => {
    const placed = await order([{ skuId: plainSkuId, quantity: 1 }]);
    const orderRow = await prisma.order.findUniqueOrThrow({
      where: { id: placed.orderId },
    });
    expect(orderRow.repEntered).toBe(false);
    expect(orderRow.salesRepId).toBe(actorId);
  });

  it("MANUAL mode blocks direct rep placement", async () => {
    await prisma.customerOrganization.update({
      where: { id: orgId },
      data: { repOrderApproval: "MANUAL" },
    });
    await setCartItem(tenantId, orgId, actorId, plainSkuId, 1);
    await expect(
      placeOrder({
        tenantId,
        customerOrgId: orgId,
        userId: actorId,
        shippingAddressId: shippingId,
        billingAddressId: shippingId,
        paymentMethodId,
        repUserId: actorId,
      }),
    ).rejects.toThrow(/manual approval/i);
    await prisma.customerOrganization.update({
      where: { id: orgId },
      data: { repOrderApproval: "AUTOMATIC" },
    });
    await setCartItem(tenantId, orgId, actorId, plainSkuId, 0);
  });
});

describe("complementary recommendations (§36)", () => {
  it("returns configured, eligible, in-stock families only", async () => {
    const recs = await complementaryFamilies(tenantId, orgId, familyId);
    expect(recs.map((f) => f.id)).toEqual([otherFamilyId]);
  });

  it("hides recommendations restricted for the org", async () => {
    await addRestriction(
      tenantId,
      { customerOrgId: orgId, familyId: otherFamilyId },
      actorId,
    );
    const recs = await complementaryFamilies(tenantId, orgId, familyId);
    expect(recs).toHaveLength(0);
    await prisma.productRestriction.deleteMany({
      where: { customerOrgId: orgId, familyId: otherFamilyId },
    });
  });
});

describe("tax exemption (§34)", () => {
  it("only APPROVED unexpired certificates make an org exempt", async () => {
    expect(await isTaxExempt(tenantId, orgId)).toBe(false);
    await submitTaxCertificate({
      tenantId,
      customerOrgId: orgId,
      documentUrl: "https://example.com/cert.pdf",
      jurisdiction: "NC",
      userId,
    });
    expect(await isTaxExempt(tenantId, orgId)).toBe(false); // pending ≠ exempt
    const certificate = await prisma.taxExemptionCertificate.findFirstOrThrow({
      where: { customerOrgId: orgId },
    });
    await reviewTaxCertificate({
      tenantId,
      certificateId: certificate.id,
      approve: true,
      actorUserId: actorId,
    });
    expect(await isTaxExempt(tenantId, orgId)).toBe(true);
    // Expire it
    await prisma.taxExemptionCertificate.update({
      where: { id: certificate.id },
      data: { expirationDate: new Date(Date.now() - 1000) },
    });
    expect(await isTaxExempt(tenantId, orgId)).toBe(false);
  });
});

describe("customer health (§42)", () => {
  it("aggregates sanely", async () => {
    const health = await customerHealth(tenantId, orgId);
    expect(Number(health.lifetimeSales)).toBeGreaterThan(0);
    expect(health.orderCount).toBeGreaterThan(0);
    expect(Number(health.averageOrderValue)).toBeCloseTo(
      Number(health.lifetimeSales) / health.orderCount,
      1,
    );
    expect(health.lastOrderAt).not.toBeNull();
  });
});

describe("decimal sanity", () => {
  it("loyalty redemption discount respects Decimal math", () => {
    const points = new Prisma.Decimal(200);
    expect(points.mul(new Prisma.Decimal(0.01)).toFixed(2)).toBe("2.00");
  });
});
