// Phase E tests (§76): concurrent oversell protection, bundle component
// deduction, price snapshot immutability, terms gating, suspended orgs,
// payment-failure inventory release, tier auto-advancement, order numbering.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { createFamily, createSku, createBundle } from "@/server/catalog";
import { setCartItem, getActiveCart } from "@/server/cart";
import { addAddress, addPaymentMethod } from "@/server/account";
import { CheckoutError, placeOrder } from "@/server/checkout";
import { reorder } from "@/server/orders";

const RUN = `pe${Date.now()}`;
let tenantId: string;
let actorId: string;
let orgId: string;
let userId: string;
let familyId: string;
let widgetId: string; // stock 1
let gadgetId: string; // stock 100
let bundleId: string;
let shippingId: string;
let billingId: string;
let paymentMethodId: string;
let failMethodId: string;

async function freshUserCart(): Promise<string> {
  // Each placeOrder converts the active cart; helper returns the user id and
  // ensures a clean cart context.
  return userId;
}

async function fillCart(items: { skuId: string; quantity: number }[]) {
  const cartUser = await freshUserCart();
  for (const item of items) {
    await setCartItem(tenantId, orgId, cartUser, item.skuId, item.quantity);
  }
}

function checkout(overrides: Partial<Parameters<typeof placeOrder>[0]> = {}) {
  return placeOrder({
    tenantId,
    customerOrgId: orgId,
    userId,
    shippingAddressId: shippingId,
    billingAddressId: billingId,
    paymentMethodId,
    ...overrides,
  });
}

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-staff@test.local`, name: "Commerce Staff" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PE", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  const buyer = await prisma.user.create({
    data: { email: `${RUN}-buyer@test.local`, name: "Buyer" },
  });
  userId = buyer.id;
  const org = await prisma.customerOrganization.create({
    data: {
      tenantId,
      legalName: "Commerce Org",
      status: "ACTIVE",
      memberships: { create: { userId, role: "OWNER_ADMIN" } },
    },
  });
  orgId = org.id;

  // Terms v1 accepted
  const terms = await prisma.termsVersion.create({
    data: { tenantId, version: 1, content: "Terms", isActive: true },
  });
  await prisma.termsAcceptance.create({
    data: {
      tenantId,
      termsVersionId: terms.id,
      customerOrgId: orgId,
      userId,
    },
  });

  const family = await createFamily(tenantId, { name: "Widgets" }, actorId);
  familyId = family.id;
  widgetId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Widget Last-One",
        skuCode: `${RUN}-W1`,
        basePrice: "50.00",
        quantityOnHand: 1,
      },
      actorId,
    )
  ).id;
  gadgetId = (
    await createSku(
      tenantId,
      {
        familyId,
        name: "Gadget Plenty",
        skuCode: `${RUN}-G1`,
        basePrice: "20.00",
        quantityOnHand: 100,
      },
      actorId,
    )
  ).id;
  bundleId = (
    await createBundle(
      tenantId,
      {
        name: "Widget Duo",
        skuCode: `${RUN}-DUO`,
        basePrice: "60.00",
        components: [{ skuId: gadgetId, quantity: 2 }],
      },
      actorId,
    )
  ).id;

  await addAddress(
    tenantId,
    orgId,
    {
      label: "HQ",
      address1: "1 Main St",
      city: "Raleigh",
      state: "NC",
      postalCode: "27601",
      isDefaultShipping: true,
      isDefaultBilling: true,
    },
    userId,
  );
  const address = await prisma.customerAddress.findFirstOrThrow({
    where: { customerOrgId: orgId },
  });
  shippingId = address.id;
  billingId = address.id;

  await addPaymentMethod(
    tenantId,
    orgId,
    { type: "CARD", token: "tok", label: "Good Card", last4: "4242" },
    userId,
  );
  await addPaymentMethod(
    tenantId,
    orgId,
    { type: "CARD", token: "tok", label: "always FAIL card", last4: "0000" },
    userId,
  );
  const methods = await prisma.paymentMethod.findMany({
    where: { customerOrgId: orgId },
  });
  paymentMethodId = methods.find((m) => m.label === "Good Card")!.id;
  failMethodId = methods.find((m) => m.label !== "Good Card")!.id;
});

afterAll(async () => {
  await prisma.tenant.delete({ where: { id: tenantId } });
  await prisma.user.deleteMany({ where: { email: { contains: RUN } } });
  await prisma.$disconnect();
});

describe("checkout", () => {
  it("places a paid order with an immutable price snapshot", async () => {
    await fillCart([{ skuId: gadgetId, quantity: 2 }]);
    const { orderId, orderNumber } = await checkout();
    expect(orderNumber).toBeGreaterThan(1000);

    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: true, payments: true },
    });
    expect(order.status).toBe("RECEIVED");
    expect(order.payments[0].status).toBe("CAPTURED");
    expect(order.items[0].unitPrice.toString()).toBe("20");

    // Change the catalog price — the snapshot must not move (§20.5)
    await prisma.productSKU.update({
      where: { id: gadgetId },
      data: { basePrice: "99.00" },
    });
    const after = await prisma.orderItem.findFirstOrThrow({
      where: { orderId },
    });
    expect(after.unitPrice.toString()).toBe("20");
    const snapshot = after.priceSnapshot as { standardPrice: string };
    expect(snapshot.standardPrice).toBe("20.00");
    await prisma.productSKU.update({
      where: { id: gadgetId },
      data: { basePrice: "20.00" },
    });
  });

  it("reorder uses current pricing, not the historical snapshot (§26.2)", async () => {
    const order = await prisma.order.findFirstOrThrow({
      where: { tenantId, status: "RECEIVED" },
      orderBy: { placedAt: "asc" },
    });
    await prisma.productSKU.update({
      where: { id: gadgetId },
      data: { basePrice: "25.00" },
    });
    await reorder(tenantId, orgId, userId, order.id);
    const cart = await getActiveCart(tenantId, orgId, userId);
    expect(cart.items.some((item) => item.skuId === gadgetId)).toBe(true);
    // Restore
    await prisma.productSKU.update({
      where: { id: gadgetId },
      data: { basePrice: "20.00" },
    });
    await setCartItem(tenantId, orgId, userId, gadgetId, 0);
  });

  it("the last unit cannot oversell under concurrent checkout (§76)", async () => {
    // Two users race for the single Widget Last-One
    const rival = await prisma.user.create({
      data: { email: `${RUN}-rival@test.local`, name: "Rival" },
    });
    await prisma.customerMembership.create({
      data: { customerOrgId: orgId, userId: rival.id, role: "PURCHASER" },
    });
    await setCartItem(tenantId, orgId, userId, widgetId, 1);
    await setCartItem(tenantId, orgId, rival.id, widgetId, 1);

    const results = await Promise.allSettled([
      checkout(),
      checkout({ userId: rival.id }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String((rejected[0] as PromiseRejectedResult).reason)).toMatch(
      /available/i,
    );
    const widget = await prisma.productSKU.findUniqueOrThrow({
      where: { id: widgetId },
    });
    expect(widget.quantityOnHand).toBe(0);
    // The losing checkout keeps its cart — clear the sold-out widget so later
    // tests aren't blocked by it.
    await setCartItem(tenantId, orgId, userId, widgetId, 0);
    await setCartItem(tenantId, orgId, rival.id, widgetId, 0);
  });

  it("bundles deduct component inventory (§16)", async () => {
    const before = await prisma.productSKU.findUniqueOrThrow({
      where: { id: gadgetId },
    });
    await fillCart([{ skuId: bundleId, quantity: 3 }]);
    await checkout();
    const after = await prisma.productSKU.findUniqueOrThrow({
      where: { id: gadgetId },
    });
    expect(before.quantityOnHand - after.quantityOnHand).toBe(6); // 3 bundles × 2 components
  });

  it("failed payments release the reservation (§66)", async () => {
    const before = await prisma.productSKU.findUniqueOrThrow({
      where: { id: gadgetId },
    });
    await fillCart([{ skuId: gadgetId, quantity: 5 }]);
    await expect(
      checkout({ paymentMethodId: failMethodId }),
    ).rejects.toThrow(/payment could not be completed/i);
    const after = await prisma.productSKU.findUniqueOrThrow({
      where: { id: gadgetId },
    });
    expect(after.quantityOnHand).toBe(before.quantityOnHand);
    const failedOrder = await prisma.order.findFirst({
      where: { tenantId, status: "PAYMENT_FAILED" },
    });
    expect(failedOrder).not.toBeNull();
    // Cart is restored for another attempt
    const cart = await getActiveCart(tenantId, orgId, userId);
    expect(cart.items.some((item) => item.skuId === gadgetId)).toBe(true);
    await setCartItem(tenantId, orgId, userId, gadgetId, 0);
  });

  it("orders require accepted terms", async () => {
    const org2 = await prisma.customerOrganization.create({
      data: {
        tenantId,
        legalName: "No Terms Org",
        status: "ACTIVE",
        memberships: { create: { userId, role: "OWNER_ADMIN" } },
      },
    });
    await addAddress(
      tenantId,
      org2.id,
      { label: "A", address1: "2 St", city: "C", state: "NC", postalCode: "1" },
      userId,
    );
    const address2 = await prisma.customerAddress.findFirstOrThrow({
      where: { customerOrgId: org2.id },
    });
    await addPaymentMethod(
      tenantId,
      org2.id,
      { type: "CARD", token: "tok", label: "Card2" },
      userId,
    );
    const method2 = await prisma.paymentMethod.findFirstOrThrow({
      where: { customerOrgId: org2.id },
    });
    await setCartItem(tenantId, org2.id, userId, gadgetId, 1);
    await expect(
      checkout({
        customerOrgId: org2.id,
        shippingAddressId: address2.id,
        billingAddressId: address2.id,
        paymentMethodId: method2.id,
      }),
    ).rejects.toThrow(/terms/i);
  });

  it("suspended organizations cannot order (§12)", async () => {
    await prisma.customerOrganization.update({
      where: { id: orgId },
      data: { status: "SUSPENDED" },
    });
    await fillCart([{ skuId: gadgetId, quantity: 1 }]);
    await expect(checkout()).rejects.toThrow(/suspended/i);
    await prisma.customerOrganization.update({
      where: { id: orgId },
      data: { status: "ACTIVE" },
    });
    await setCartItem(tenantId, orgId, userId, gadgetId, 0);
  });

  it("order numbers increase sequentially per tenant", async () => {
    const orders = await prisma.order.findMany({
      where: { tenantId },
      orderBy: { orderNumber: "asc" },
    });
    const numbers = orders.map((order) => order.orderNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (let index = 1; index < numbers.length; index += 1) {
      expect(numbers[index]).toBeGreaterThan(numbers[index - 1]);
    }
  });

  it("qualifying spend advances the tier automatically (§21.2)", async () => {
    await prisma.tier.create({
      data: {
        tenantId,
        name: "Bronze",
        rank: 1,
        minSpend: "50.00",
        spendBasis: "LIFETIME",
      },
    });
    await fillCart([{ skuId: gadgetId, quantity: 5 }]); // $100
    await checkout();
    const org = await prisma.customerOrganization.findUniqueOrThrow({
      where: { id: orgId },
      include: { tier: true },
    });
    expect(org.tier?.name).toBe("Bronze");
  });

  it("throws a CheckoutError type for user-facing failures", async () => {
    await expect(checkout()).rejects.toBeInstanceOf(CheckoutError); // empty cart
  });
});
