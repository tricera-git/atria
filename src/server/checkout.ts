import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { getActiveCart } from "@/server/cart";
import { priceForCustomer } from "@/server/pricing";
import { skuVisibilityWhere } from "@/server/catalog-eligibility";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import { getPaymentGateway } from "@/server/payments";
import { recalculateTier } from "@/server/tier-qualification";
import { lockedBalance, writeLedgerEntry } from "@/server/store-credit";
import { emitEvent } from "@/server/events";
import {
  activeAccelerators,
  computeEarnPoints,
  consumeForRedemption,
  getLoyaltyConfig,
  recordEarn,
  restoreRedemption,
} from "@/server/loyalty";

// Checkout (codex §23, §66, §71). Flow:
//   1. Revalidate everything server-side: org status, terms, addresses,
//      payment method, product eligibility, minimum quantities.
//   2. Reprice the cart — the final authoritative price (§20.6).
//   3. TX1: reserve inventory under row locks (last unit cannot oversell,
//      bundles deduct components), allocate the order number, create the
//      order (PENDING_PAYMENT) with immutable price snapshots.
//   4. Charge the gateway (outside the DB transaction).
//   5. TX2: success → RECEIVED + captured payment; failure → release the
//      reservation and mark PAYMENT_FAILED.
//   6. Post-order: confirmation email, spend-based tier recalculation.

export class CheckoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutError";
  }
}

interface PlaceOrderInput {
  tenantId: string;
  customerOrgId: string;
  userId: string;
  shippingAddressId: string;
  billingAddressId: string;
  paymentMethodId: string;
  poNumber?: string;
  // Loyalty points the customer chose to redeem (§35.2)
  redeemPoints?: number;
  // Set when a sales rep places the order for an assigned customer (§31).
  // The rep is the actual actor; attribution goes to them (§33).
  repUserId?: string;
}

function addressSnapshot(address: {
  label: string;
  contactName: string | null;
  phone: string | null;
  address1: string;
  address2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}) {
  return {
    label: address.label,
    contactName: address.contactName,
    phone: address.phone,
    address1: address.address1,
    address2: address.address2,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode,
    country: address.country,
  };
}

export async function placeOrder(
  input: PlaceOrderInput,
): Promise<{ orderId: string; orderNumber: number }> {
  const { tenantId, customerOrgId, userId } = input;

  const [org, settings, cart, termsAccepted] = await Promise.all([
    prisma.customerOrganization.findFirst({
      where: { id: customerOrgId, tenantId },
    }),
    prisma.tenantCatalogSettings.findUnique({ where: { tenantId } }),
    getActiveCart(tenantId, customerOrgId, userId),
    orgHasAcceptedActiveTerms(tenantId, customerOrgId),
  ]);
  if (!org) throw new CheckoutError("Customer organization not found.");
  if (org.status !== "ACTIVE") {
    throw new CheckoutError("Your account is suspended from ordering.");
  }
  if (input.repUserId && org.repOrderApproval === "MANUAL") {
    throw new CheckoutError(
      "This customer requires manual approval — send a quote for the customer to review and check out.",
    );
  }
  const salesRepId = input.repUserId ?? org.assignedSalesRepId ?? null;
  if (!termsAccepted) {
    throw new CheckoutError(
      "Terms must be accepted before your first order.",
    );
  }
  if (cart.items.length === 0) throw new CheckoutError("Your cart is empty.");

  const poMode = settings?.poNumberMode ?? "OPTIONAL";
  const poNumber = input.poNumber?.trim() || null;
  if (poMode === "REQUIRED" && !poNumber) {
    throw new CheckoutError("A PO number is required.");
  }

  const [shippingAddress, billingAddress, paymentMethod] = await Promise.all([
    prisma.customerAddress.findFirst({
      where: {
        id: input.shippingAddressId,
        tenantId,
        customerOrgId,
        isActive: true,
      },
    }),
    prisma.customerAddress.findFirst({
      where: {
        id: input.billingAddressId,
        tenantId,
        customerOrgId,
        isActive: true,
      },
    }),
    prisma.paymentMethod.findFirst({
      where: {
        id: input.paymentMethodId,
        tenantId,
        customerOrgId,
        status: "ACTIVE",
      },
    }),
  ]);
  if (!shippingAddress) throw new CheckoutError("Select a shipping address.");
  if (!billingAddress) throw new CheckoutError("Select a billing address.");
  if (!paymentMethod) throw new CheckoutError("Select a payment method.");

  // Eligibility + minimums revalidated immediately before payment (§71)
  const visibleSkus = await prisma.productSKU.findMany({
    where: {
      ...skuVisibilityWhere(tenantId, customerOrgId),
      id: { in: cart.items.map((item) => item.skuId) },
    },
    include: { components: true, family: true },
  });
  const skuById = new Map(visibleSkus.map((sku) => [sku.id, sku]));
  const outOfStockOk = settings?.outOfStockPurchasable ?? false;
  for (const item of cart.items) {
    const sku = skuById.get(item.skuId);
    if (!sku) {
      throw new CheckoutError(
        `${item.sku.name} is no longer available to your account.`,
      );
    }
    if (
      ["HIDDEN", "DISCONTINUED", "RESTRICTED", "COMING_SOON"].includes(sku.status)
    ) {
      throw new CheckoutError(`${sku.name} is not currently purchasable.`);
    }
    if (sku.status === "OUT_OF_STOCK" && !outOfStockOk) {
      throw new CheckoutError(`${sku.name} is out of stock.`);
    }
    if (item.quantity < sku.minQuantity) {
      throw new CheckoutError(
        `${sku.name}: minimum quantity is ${sku.minQuantity}.`,
      );
    }
  }

  // Final authoritative repricing (§20.6, §37)
  const pricing = await priceForCustomer(
    tenantId,
    customerOrgId,
    cart.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
  );
  const subtotal = new Prisma.Decimal(pricing.subtotal);
  const loyaltyConfig = await getLoyaltyConfig(tenantId);
  const requestedPoints = new Prisma.Decimal(
    Math.max(0, input.redeemPoints ?? 0).toFixed(2),
  );

  // Expand inventory needs: bundles reserve their components (§16)
  const needs = new Map<string, number>();
  for (const item of cart.items) {
    const sku = skuById.get(item.skuId)!;
    if (sku.isBundle) {
      for (const component of sku.components) {
        needs.set(
          component.componentSkuId,
          (needs.get(component.componentSkuId) ?? 0) +
            component.quantity * item.quantity,
        );
      }
    } else if (sku.trackInventory) {
      needs.set(sku.id, (needs.get(sku.id) ?? 0) + item.quantity);
    }
  }

  // TX1 — reserve inventory + redeem loyalty + apply store credit + create
  // the pending order
  const created = await prisma.$transaction(async (tx) => {
    // lockedBalance takes the customer-org row lock, serializing concurrent
    // checkouts so neither store credit nor loyalty can be double-spent.
    const creditBalance = await lockedBalance(tx, tenantId, customerOrgId);

    // Loyalty redemption applies first (§71), then store credit (§25).
    const loyalty = loyaltyConfig.enabled
      ? await consumeForRedemption(tx, {
          tenantId,
          customerOrgId,
          orderId: null,
          requestedPoints,
          redemptionRate: loyaltyConfig.redemptionRate,
          maxDiscount: subtotal,
        })
      : {
          points: new Prisma.Decimal(0),
          discount: new Prisma.Decimal(0),
          redeemEntryId: null,
        };
    const total = subtotal.sub(loyalty.discount);
    const creditApplied = Prisma.Decimal.min(creditBalance, total);

    const needIds = [...needs.keys()];
    if (needIds.length) {
      // Row locks serialize concurrent checkouts on the same SKUs (§66)
      const locked = await tx.$queryRaw<
        { id: string; quantityOnHand: number; trackInventory: boolean; name: string }[]
      >(Prisma.sql`
        SELECT id, "quantityOnHand", "trackInventory", name
        FROM product_skus
        WHERE "tenantId" = ${tenantId} AND id IN (${Prisma.join(needIds)})
        FOR UPDATE
      `);
      for (const row of locked) {
        const needed = needs.get(row.id) ?? 0;
        if (row.trackInventory && !outOfStockOk && row.quantityOnHand < needed) {
          throw new CheckoutError(
            `Only ${Math.max(row.quantityOnHand, 0)} unit(s) of ${row.name} are currently available.`,
          );
        }
      }
      for (const [skuId, needed] of needs) {
        await tx.productSKU.update({
          where: { id: skuId },
          data: { quantityOnHand: { decrement: needed } },
        });
      }
    }

    const [counter] = await tx.$queryRaw<{ lastOrderNumber: number }[]>(
      Prisma.sql`
        INSERT INTO tenant_counters ("tenantId", "lastOrderNumber")
        VALUES (${tenantId}, 1001)
        ON CONFLICT ("tenantId")
        DO UPDATE SET "lastOrderNumber" = tenant_counters."lastOrderNumber" + 1
        RETURNING "lastOrderNumber"
      `,
    );

    const order = await tx.order.create({
      data: {
        tenantId,
        customerOrgId,
        orderNumber: counter.lastOrderNumber,
        placedByUserId: userId,
        status: "PENDING_PAYMENT",
        poNumber,
        shippingAddress: addressSnapshot(shippingAddress),
        billingAddress: addressSnapshot(billingAddress),
        subtotal,
        creditApplied,
        loyaltyPointsRedeemed: loyalty.points,
        loyaltyDiscount: loyalty.discount,
        salesRepId,
        repEntered: Boolean(input.repUserId),
        total,
        freeShipping: pricing.freeShipping,
        items: {
          create: pricing.lines.map((line) => ({
            skuId: line.skuId,
            skuCode: line.skuCode,
            name: line.name,
            isBundle: skuById.get(line.skuId)?.isBundle ?? false,
            quantity: line.quantity,
            unitPrice: new Prisma.Decimal(line.finalUnitPrice),
            lineTotal: new Prisma.Decimal(line.lineTotal),
            priceSnapshot: line as unknown as Prisma.InputJsonValue,
          })),
        },
        statusHistory: {
          create: { status: "PENDING_PAYMENT", actorUserId: userId },
        },
      },
    });

    if (needs.size) {
      await tx.inventoryAdjustment.createMany({
        data: [...needs.entries()].map(([skuId, needed]) => ({
          tenantId,
          skuId,
          delta: -needed,
          reason: "ORDER" as const,
          orderId: order.id,
        })),
      });
    }

    if (loyalty.redeemEntryId) {
      await tx.loyaltyLedger.update({
        where: { id: loyalty.redeemEntryId },
        data: { orderId: order.id },
      });
    }

    if (creditApplied.gt(0)) {
      await writeLedgerEntry(tx, {
        tenantId,
        customerOrgId,
        amount: creditApplied.neg(),
        type: "ORDER_APPLIED",
        orderId: order.id,
        actorUserId: userId,
        note: `Applied to order #${counter.lastOrderNumber}`,
        balanceBefore: creditBalance,
      });
    }

    const chargeAmount = total.sub(creditApplied);
    const payment = await tx.payment.create({
      data: {
        tenantId,
        orderId: order.id,
        paymentMethodId: paymentMethod.id,
        amount: chargeAmount,
      },
    });

    await tx.cart.update({
      where: { id: cart.id },
      data: { status: "CONVERTED" },
    });

    await audit(
      {
        tenantId,
        actorUserId: userId,
        action: "order.created",
        entityType: "Order",
        entityId: order.id,
        newValue: {
          orderNumber: counter.lastOrderNumber,
          total: total.toString(),
          items: pricing.lines.length,
        },
        metadata: { customerOrgId },
      },
      tx,
    );
    return {
      order,
      paymentId: payment.id,
      chargeAmount,
      creditApplied,
      total,
      loyaltyRedeemed: loyalty.points,
    };
  });

  // Charge — outside the DB transaction. Fully credit-covered orders skip the
  // gateway entirely.
  const charge = created.chargeAmount.lte(0)
    ? ({ ok: true, transactionId: "store-credit" } as const)
    : await getPaymentGateway().charge({
        tenantId,
        gatewayCustomerId: paymentMethod.gatewayCustomerId,
        gatewayMethodId: paymentMethod.gatewayMethodId,
        amount: created.chargeAmount.toFixed(2),
        orderRef: `order-${created.order.orderNumber}`,
      });

  if (!charge.ok) {
    // TX2 (failure) — release the reservation, reverse applied credit, mark
    // the order failed
    await prisma.$transaction(async (tx) => {
      if (created.creditApplied.gt(0)) {
        const balance = await lockedBalance(tx, tenantId, customerOrgId);
        await writeLedgerEntry(tx, {
          tenantId,
          customerOrgId,
          amount: created.creditApplied,
          type: "REVERSAL",
          orderId: created.order.id,
          note: `Payment failed for order #${created.order.orderNumber}`,
          balanceBefore: balance,
        });
      }
      if (created.loyaltyRedeemed.gt(0)) {
        await restoreRedemption(tx, tenantId, created.order.id);
      }
      for (const [skuId, needed] of needs) {
        await tx.productSKU.update({
          where: { id: skuId },
          data: { quantityOnHand: { increment: needed } },
        });
      }
      if (needs.size) {
        await tx.inventoryAdjustment.createMany({
          data: [...needs.entries()].map(([skuId, needed]) => ({
            tenantId,
            skuId,
            delta: needed,
            reason: "RELEASE" as const,
            orderId: created.order.id,
          })),
        });
      }
      await tx.payment.update({
        where: { id: created.paymentId },
        data: { status: "FAILED", failureReason: charge.error },
      });
      await tx.order.update({
        where: { id: created.order.id },
        data: {
          status: "PAYMENT_FAILED",
          statusHistory: {
            create: { status: "PAYMENT_FAILED", note: charge.error },
          },
        },
      });
      await tx.cart.update({ where: { id: cart.id }, data: { status: "ACTIVE" } });
      await audit(
        {
          tenantId,
          actorUserId: userId,
          action: "payment.failed",
          entityType: "Order",
          entityId: created.order.id,
          metadata: { reason: charge.error },
        },
        tx,
      );
    });
    await emitEvent(tenantId, "payment.failed", {
      customerOrgId,
      orderId: created.order.id,
      orderNumber: created.order.orderNumber,
      total: Number(created.total),
      reason: charge.error,
    });
    throw new CheckoutError(
      "Your payment could not be completed. Please try another payment method.",
    );
  }

  // TX2 (success) — capture + RECEIVED + loyalty earn (§35)
  const accelerators = loyaltyConfig.enabled
    ? await activeAccelerators(tenantId)
    : [];
  const earnedPoints = loyaltyConfig.enabled
    ? computeEarnPoints({
        lines: pricing.lines.map((line) => ({
          ...line,
          familyId: skuById.get(line.skuId)?.familyId ?? null,
        })),
        pointsPerDollar: loyaltyConfig.pointsPerDollar,
        loyaltyDiscount: created.order.loyaltyDiscount,
        accelerators,
      })
    : new Prisma.Decimal(0);
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: created.paymentId },
      data: { status: "CAPTURED", gatewayTransactionId: charge.transactionId },
    });
    await tx.order.update({
      where: { id: created.order.id },
      data: {
        status: "RECEIVED",
        statusHistory: { create: { status: "RECEIVED" } },
      },
    });
    if (loyaltyConfig.enabled) {
      await recordEarn(tx, {
        tenantId,
        customerOrgId,
        orderId: created.order.id,
        orderNumber: created.order.orderNumber,
        points: earnedPoints,
      });
    }
    await audit(
      {
        tenantId,
        actorUserId: userId,
        action: "order.paid",
        entityType: "Order",
        entityId: created.order.id,
        newValue: {
          transactionId: charge.transactionId,
          amount: created.total.toString(),
        },
      },
      tx,
    );
  });

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user) {
    await sendMail({
      to: user.email,
      subject: `Order #${created.order.orderNumber} confirmed`,
      text: `Thanks — your order #${created.order.orderNumber} for $${created.total.toFixed(2)} has been received.`,
      tenantId,
    });
  }

  // Spend-based tier movement (§21.2) — never blocks the order
  try {
    await recalculateTier(tenantId, customerOrgId);
  } catch (error) {
    console.error("[tier] recalculation failed", error);
  }

  const eventData = {
    customerOrgId,
    orderId: created.order.id,
    orderNumber: created.order.orderNumber,
    total: Number(created.total),
    skuCodes: [...skuById.values()].map((sku) => sku.skuCode),
    familySlugs: [
      ...new Set(
        [...skuById.values()]
          .map((sku) => sku.family?.slug)
          .filter((slug): slug is string => Boolean(slug)),
      ),
    ],
  };
  await emitEvent(tenantId, "order.created", eventData);
  await emitEvent(tenantId, "order.paid", eventData);
  // Rep-attributed orders accrue commission (design screen 18)
  try {
    const { accrueCommissionForOrder } = await import("@/server/commissions");
    await accrueCommissionForOrder(tenantId, created.order.id);
  } catch (error) {
    console.error("[commissions] accrual failed", error);
  }
  if (earnedPoints.gt(0)) {
    await emitEvent(tenantId, "loyalty.earned", {
      customerOrgId,
      orderId: created.order.id,
      points: Number(earnedPoints),
    });
  }
  if (created.loyaltyRedeemed.gt(0)) {
    await emitEvent(tenantId, "loyalty.redeemed", {
      customerOrgId,
      orderId: created.order.id,
      points: Number(created.loyaltyRedeemed),
    });
  }

  return { orderId: created.order.id, orderNumber: created.order.orderNumber };
}
