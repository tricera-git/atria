import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { getPaymentGateway } from "@/server/payments";
import {
  grantStoreCredit,
} from "@/server/store-credit";
import { reverseEarnForRefund } from "@/server/loyalty";
import { emitEvent } from "@/server/events";
import type { ReturnResolution } from "@/generated/prisma/client";

// Fulfillment (codex §45, §55–57): split shipments with lot assignment,
// cancellation requests that never auto-refund, returns/RMA resolving to a
// gateway refund or store credit.

// ─── Shipments ───────────────────────────────────────────────────────────────

// Quantities already shipped per order item.
async function shippedQuantities(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<Map<string, number>> {
  const rows = await tx.shipmentItem.findMany({
    where: { shipment: { orderId } },
    select: { orderItemId: true, quantity: true },
  });
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(row.orderItemId, (map.get(row.orderItemId) ?? 0) + row.quantity);
  }
  return map;
}

export async function createShipment(input: {
  tenantId: string;
  orderId: string;
  carrier?: string;
  trackingNumber?: string;
  note?: string;
  items: { orderItemId: string; quantity: number; lotId?: string }[];
  actorUserId: string;
}): Promise<void> {
  const items = input.items.filter((item) => item.quantity > 0);
  if (items.length === 0) throw new Error("Nothing to ship.");

  const orderNumber = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: input.orderId, tenantId: input.tenantId },
      include: { items: { include: { sku: true } }, placedBy: true },
    });
    if (!order) throw new Error("Order not found.");
    if (!["RECEIVED", "SHIPPED"].includes(order.status)) {
      throw new Error(`Cannot ship an order in status ${order.status}.`);
    }

    const alreadyShipped = await shippedQuantities(tx, order.id);
    for (const item of items) {
      const orderItem = order.items.find((oi) => oi.id === item.orderItemId);
      if (!orderItem) throw new Error("Order item not found.");
      const remaining =
        orderItem.quantity - (alreadyShipped.get(orderItem.id) ?? 0);
      if (item.quantity > remaining) {
        throw new Error(
          `${orderItem.name}: only ${remaining} unit(s) remain unshipped.`,
        );
      }
      // Lot assignment (§45): lot must belong to the item's family (or the
      // exact SKU when variant-scoped) and have enough quantity.
      if (item.lotId) {
        const lot = await tx.lot.findFirst({
          where: { id: item.lotId, tenantId: input.tenantId },
        });
        if (!lot) throw new Error("Lot not found.");
        const familyId = orderItem.sku?.familyId;
        if (!familyId || lot.familyId !== familyId) {
          throw new Error(
            `Lot ${lot.lotNumber} does not belong to ${orderItem.name}'s family.`,
          );
        }
        if (lot.skuId && lot.skuId !== orderItem.skuId) {
          throw new Error(
            `Lot ${lot.lotNumber} is scoped to a different variant.`,
          );
        }
        if (lot.quantity < item.quantity) {
          throw new Error(
            `Lot ${lot.lotNumber} has only ${lot.quantity} unit(s) left.`,
          );
        }
        await tx.lot.update({
          where: { id: lot.id },
          data: { quantity: { decrement: item.quantity } },
        });
      }
    }

    const shipment = await tx.shipment.create({
      data: {
        tenantId: input.tenantId,
        orderId: order.id,
        carrier: input.carrier?.trim() || null,
        trackingNumber: input.trackingNumber?.trim() || null,
        note: input.note?.trim() || null,
        createdById: input.actorUserId,
        items: {
          create: items.map((item) => ({
            orderItemId: item.orderItemId,
            quantity: item.quantity,
            lotId: item.lotId ?? null,
          })),
        },
      },
    });

    // Order becomes SHIPPED once every item is fully shipped (§26/§55)
    const nowShipped = await shippedQuantities(tx, order.id);
    const fullyShipped = order.items.every(
      (orderItem) => (nowShipped.get(orderItem.id) ?? 0) >= orderItem.quantity,
    );
    if (fullyShipped && order.status === "RECEIVED") {
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: "SHIPPED",
          statusHistory: {
            create: { status: "SHIPPED", actorUserId: input.actorUserId },
          },
        },
      });
    }

    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: "order.shipment_created",
        entityType: "Shipment",
        entityId: shipment.id,
        newValue: {
          orderNumber: order.orderNumber,
          tracking: input.trackingNumber ?? null,
          items: items.length,
          fullyShipped,
        },
      },
      tx,
    );
    return order.orderNumber;
  });

  const order = await prisma.order.findFirst({
    where: { id: input.orderId },
    include: { placedBy: true },
  });
  if (order) {
    await sendMail({
      to: order.placedBy.email,
      subject: `Order #${orderNumber} — shipment on the way`,
      text: `A shipment for your order #${orderNumber} is on the way.${input.trackingNumber ? ` Tracking: ${input.carrier ?? ""} ${input.trackingNumber}` : ""}`,
      tenantId: input.tenantId,
    });
    await emitEvent(input.tenantId, "order.shipped", {
      customerOrgId: order.customerOrgId,
      orderId: order.id,
      orderNumber,
      trackingNumber: input.trackingNumber ?? null,
      carrier: input.carrier ?? null,
    });
  }
}

export async function markShipmentDelivered(
  tenantId: string,
  shipmentId: string,
  actorUserId: string,
): Promise<void> {
  const delivered = await prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, tenantId },
      include: { order: { include: { items: true, shipments: true } } },
    });
    if (!shipment) throw new Error("Shipment not found.");
    if (shipment.status === "DELIVERED") return null;
    await tx.shipment.update({
      where: { id: shipment.id },
      data: { status: "DELIVERED", deliveredAt: new Date() },
    });

    const allDelivered = shipment.order.shipments.every(
      (s) => s.id === shipment.id || s.status === "DELIVERED",
    );
    const shipped = await shippedQuantities(tx, shipment.orderId);
    const fullyShipped = shipment.order.items.every(
      (orderItem) => (shipped.get(orderItem.id) ?? 0) >= orderItem.quantity,
    );
    const orderDelivered =
      allDelivered && fullyShipped && shipment.order.status === "SHIPPED";
    if (orderDelivered) {
      await tx.order.update({
        where: { id: shipment.orderId },
        data: {
          status: "DELIVERED",
          statusHistory: {
            create: { status: "DELIVERED", actorUserId },
          },
        },
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: "order.shipment_delivered",
        entityType: "Shipment",
        entityId: shipment.id,
      },
      tx,
    );
    return orderDelivered
      ? {
          orderId: shipment.orderId,
          orderNumber: shipment.order.orderNumber,
          customerOrgId: shipment.order.customerOrgId,
        }
      : null;
  });
  if (delivered) {
    await emitEvent(tenantId, "order.delivered", delivered);
  }
}

// ─── Refunds (§54) ───────────────────────────────────────────────────────────

export async function issueRefund(input: {
  tenantId: string;
  orderId: string;
  amount: string | Prisma.Decimal;
  reason: string;
  actorUserId: string;
}): Promise<void> {
  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2);
  if (amount.lte(0)) throw new Error("Refund amount must be positive.");

  const payment = await prisma.payment.findFirst({
    where: {
      tenantId: input.tenantId,
      orderId: input.orderId,
      status: { in: ["CAPTURED", "PARTIALLY_REFUNDED"] },
    },
    include: { refunds: { where: { status: "COMPLETED" } } },
  });
  if (!payment) throw new Error("No refundable payment on this order.");
  const alreadyRefunded = payment.refunds.reduce(
    (sum, refund) => sum.add(refund.amount),
    new Prisma.Decimal(0),
  );
  const refundable = payment.amount.sub(alreadyRefunded);
  if (amount.gt(refundable)) {
    throw new Error(
      `Only $${refundable.toFixed(2)} remains refundable on this payment.`,
    );
  }

  // Gateway call first; a declined refund records nothing but an audit trail.
  const result =
    payment.gatewayTransactionId === "store-credit"
      ? ({ ok: false, error: "This order was paid entirely with store credit — grant store credit instead." } as const)
      : await getPaymentGateway().refund({
          tenantId: input.tenantId,
          transactionId: payment.gatewayTransactionId ?? "",
          amount: amount.toFixed(2),
        });
  if (!result.ok) throw new Error(result.error);

  await prisma.$transaction(async (tx) => {
    await tx.refund.create({
      data: {
        tenantId: input.tenantId,
        orderId: input.orderId,
        paymentId: payment.id,
        amount,
        status: "COMPLETED",
        gatewayRefundId: result.refundId,
        reason: input.reason.trim() || null,
        createdById: input.actorUserId,
      },
    });
    const totalRefunded = alreadyRefunded.add(amount);
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: totalRefunded.gte(payment.amount)
          ? "REFUNDED"
          : "PARTIALLY_REFUNDED",
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: "payment.refunded",
        entityType: "Order",
        entityId: input.orderId,
        newValue: { amount: amount.toString(), reason: input.reason },
      },
      tx,
    );
  });

  // Refunds reverse associated earned loyalty points (§35)
  await reverseEarnForRefund({
    tenantId: input.tenantId,
    orderId: input.orderId,
    refundedAmount: amount,
  });

  const order = await prisma.order.findFirst({
    where: { id: input.orderId },
    include: { placedBy: true },
  });
  if (order) {
    await sendMail({
      to: order.placedBy.email,
      subject: `Refund issued for order #${order.orderNumber}`,
      text: `A refund of $${amount.toFixed(2)} has been issued for order #${order.orderNumber}.`,
      tenantId: input.tenantId,
    });
    await emitEvent(input.tenantId, "order.refunded", {
      customerOrgId: order.customerOrgId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      amount: Number(amount),
      reason: input.reason || null,
    });
    try {
      const { holdCommissionForRefund } = await import("@/server/commissions");
      await holdCommissionForRefund(input.tenantId, order.id, amount.toFixed(2));
    } catch (error) {
      console.error("[commissions] refund hold failed", error);
    }
  }
}

// ─── Cancellation requests (§57) ─────────────────────────────────────────────

export async function requestCancellation(input: {
  tenantId: string;
  customerOrgId: string;
  orderId: string;
  userId: string;
  reason?: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        id: input.orderId,
        tenantId: input.tenantId,
        customerOrgId: input.customerOrgId,
      },
    });
    if (!order) throw new Error("Order not found.");
    if (order.status !== "RECEIVED") {
      throw new Error("Only unshipped orders can request cancellation.");
    }
    const open = await tx.cancellationRequest.findFirst({
      where: { orderId: order.id, status: "REQUESTED" },
    });
    if (open) throw new Error("A cancellation request is already open.");
    const request = await tx.cancellationRequest.create({
      data: {
        tenantId: input.tenantId,
        orderId: order.id,
        requestedById: input.userId,
        reason: input.reason?.trim() || null,
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.userId,
        action: "order.cancellation_requested",
        entityType: "CancellationRequest",
        entityId: request.id,
        metadata: { orderNumber: order.orderNumber },
      },
      tx,
    );
  });
}

export async function declineCancellation(
  tenantId: string,
  requestId: string,
  note: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const request = await tx.cancellationRequest.findFirst({
      where: { id: requestId, tenantId, status: "REQUESTED" },
      include: { order: { include: { placedBy: true } } },
    });
    if (!request) throw new Error("Open cancellation request not found.");
    await tx.cancellationRequest.update({
      where: { id: request.id },
      data: {
        status: "DECLINED",
        decidedById: actorUserId,
        decidedAt: new Date(),
        note: note.trim() || null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "order.cancellation_declined",
        entityType: "CancellationRequest",
        entityId: request.id,
      },
      tx,
    );
  });
}

// Completes a cancellation: restocks unshipped inventory, refunds via the
// chosen resolution, cancels the order. Staff-controlled — approval alone
// never moves money (§57).
export async function completeCancellation(input: {
  tenantId: string;
  orderId: string;
  requestId?: string;
  resolution: ReturnResolution;
  actorUserId: string;
}): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { id: input.orderId, tenantId: input.tenantId },
    include: { items: { include: { sku: true } }, placedBy: true },
  });
  if (!order) throw new Error("Order not found.");
  if (order.status !== "RECEIVED") {
    throw new Error("Only unshipped orders can be cancelled.");
  }

  const chargedAmount = order.total.sub(order.creditApplied);

  // Refund the charged portion first (outside our transaction — gateway).
  if (input.resolution === "REFUND" && chargedAmount.gt(0)) {
    await issueRefund({
      tenantId: input.tenantId,
      orderId: order.id,
      amount: chargedAmount,
      reason: "Order cancellation",
      actorUserId: input.actorUserId,
    });
  }

  await prisma.$transaction(async (tx) => {
    // Restock reserved inventory (bundles restock components)
    for (const item of order.items) {
      if (!item.sku) continue;
      if (item.isBundle) {
        const components = await tx.bundleComponent.findMany({
          where: { bundleSkuId: item.sku.id },
        });
        for (const component of components) {
          await tx.productSKU.update({
            where: { id: component.componentSkuId },
            data: {
              quantityOnHand: {
                increment: component.quantity * item.quantity,
              },
            },
          });
          await tx.inventoryAdjustment.create({
            data: {
              tenantId: input.tenantId,
              skuId: component.componentSkuId,
              delta: component.quantity * item.quantity,
              reason: "RELEASE",
              orderId: order.id,
              actorUserId: input.actorUserId,
              note: "Order cancelled",
            },
          });
        }
      } else if (item.sku.trackInventory) {
        await tx.productSKU.update({
          where: { id: item.sku.id },
          data: { quantityOnHand: { increment: item.quantity } },
        });
        await tx.inventoryAdjustment.create({
          data: {
            tenantId: input.tenantId,
            skuId: item.sku.id,
            delta: item.quantity,
            reason: "RELEASE",
            orderId: order.id,
            actorUserId: input.actorUserId,
            note: "Order cancelled",
          },
        });
      }
    }
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        statusHistory: {
          create: { status: "CANCELLED", actorUserId: input.actorUserId },
        },
      },
    });
    if (input.requestId) {
      await tx.cancellationRequest.updateMany({
        where: { id: input.requestId, tenantId: input.tenantId },
        data: {
          status: "COMPLETED",
          decidedById: input.actorUserId,
          decidedAt: new Date(),
        },
      });
    }
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: "order.cancelled",
        entityType: "Order",
        entityId: order.id,
        newValue: { resolution: input.resolution },
      },
      tx,
    );
  });

  // Store-credit resolution covers the charged portion; credit that was
  // applied to the order is always returned as credit.
  if (input.resolution === "STORE_CREDIT" && chargedAmount.gt(0)) {
    await grantStoreCredit({
      tenantId: input.tenantId,
      customerOrgId: order.customerOrgId,
      amount: chargedAmount,
      type: "REFUND_CREDIT",
      orderId: order.id,
      note: `Cancellation of order #${order.orderNumber}`,
      actorUserId: input.actorUserId,
    });
    await reverseEarnForRefund({
      tenantId: input.tenantId,
      orderId: order.id,
      refundedAmount: chargedAmount,
    });
  }
  if (order.creditApplied.gt(0)) {
    await grantStoreCredit({
      tenantId: input.tenantId,
      customerOrgId: order.customerOrgId,
      amount: order.creditApplied,
      type: "REVERSAL",
      orderId: order.id,
      note: `Store credit returned from cancelled order #${order.orderNumber}`,
      actorUserId: input.actorUserId,
    });
  }

  await sendMail({
    to: order.placedBy.email,
    subject: `Order #${order.orderNumber} cancelled`,
    text: `Your order #${order.orderNumber} has been cancelled and ${
      input.resolution === "REFUND"
        ? "refunded to your payment method"
        : "credited to your account as store credit"
    }.`,
    tenantId: input.tenantId,
  });
}

// ─── Returns / RMA (§56) ─────────────────────────────────────────────────────

export async function requestReturn(input: {
  tenantId: string;
  customerOrgId: string;
  orderId: string;
  userId: string;
  resolution: ReturnResolution;
  reason?: string;
  items: { orderItemId: string; quantity: number }[];
}): Promise<void> {
  const items = input.items.filter((item) => item.quantity > 0);
  if (items.length === 0) throw new Error("Select at least one item.");
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        id: input.orderId,
        tenantId: input.tenantId,
        customerOrgId: input.customerOrgId,
      },
      include: { items: true },
    });
    if (!order) throw new Error("Order not found.");
    if (!["SHIPPED", "DELIVERED"].includes(order.status)) {
      throw new Error("Only shipped or delivered orders can be returned.");
    }
    for (const item of items) {
      const orderItem = order.items.find((oi) => oi.id === item.orderItemId);
      if (!orderItem) throw new Error("Order item not found.");
      if (item.quantity > orderItem.quantity) {
        throw new Error(
          `${orderItem.name}: cannot return more than ${orderItem.quantity}.`,
        );
      }
    }
    const returnRequest = await tx.return.create({
      data: {
        tenantId: input.tenantId,
        orderId: order.id,
        requestedById: input.userId,
        resolution: input.resolution,
        reason: input.reason?.trim() || null,
        items: {
          create: items.map((item) => ({
            orderItemId: item.orderItemId,
            quantity: item.quantity,
          })),
        },
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.userId,
        action: "order.return_requested",
        entityType: "Return",
        entityId: returnRequest.id,
        metadata: { orderNumber: order.orderNumber },
      },
      tx,
    );
  });
}

export async function decideReturn(input: {
  tenantId: string;
  returnId: string;
  approve: boolean;
  note?: string;
  actorUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const returnRequest = await tx.return.findFirst({
      where: { id: input.returnId, tenantId: input.tenantId, status: "REQUESTED" },
    });
    if (!returnRequest) throw new Error("Open return not found.");
    let rmaNumber: number | null = null;
    if (input.approve) {
      const [counter] = await tx.$queryRaw<{ lastRmaNumber: number }[]>(
        Prisma.sql`
          INSERT INTO tenant_counters ("tenantId", "lastOrderNumber", "lastRmaNumber")
          VALUES (${input.tenantId}, 1000, 5001)
          ON CONFLICT ("tenantId")
          DO UPDATE SET "lastRmaNumber" = tenant_counters."lastRmaNumber" + 1
          RETURNING "lastRmaNumber"
        `,
      );
      rmaNumber = counter.lastRmaNumber;
    }
    await tx.return.update({
      where: { id: returnRequest.id },
      data: {
        status: input.approve ? "APPROVED" : "DECLINED",
        rmaNumber,
        internalNote: input.note?.trim() || null,
        decidedById: input.actorUserId,
        decidedAt: new Date(),
      },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: input.approve ? "order.return_approved" : "order.return_declined",
        entityType: "Return",
        entityId: returnRequest.id,
        newValue: { rmaNumber },
      },
      tx,
    );
  });
}

// Completes an approved return: refund or store credit for the returned
// items' value (per the §20.5 snapshot unit prices).
export async function completeReturn(input: {
  tenantId: string;
  returnId: string;
  restock: boolean;
  actorUserId: string;
}): Promise<void> {
  const returnRequest = await prisma.return.findFirst({
    where: { id: input.returnId, tenantId: input.tenantId, status: "APPROVED" },
    include: {
      order: { include: { placedBy: true } },
      items: { include: { orderItem: { include: { sku: true } } } },
    },
  });
  if (!returnRequest) throw new Error("Approved return not found.");

  const value = returnRequest.items.reduce(
    (sum, item) =>
      sum.add(item.orderItem.unitPrice.mul(item.quantity)),
    new Prisma.Decimal(0),
  ).toDecimalPlaces(2);

  if (returnRequest.resolution === "REFUND") {
    await issueRefund({
      tenantId: input.tenantId,
      orderId: returnRequest.orderId,
      amount: value,
      reason: `Return RMA-${returnRequest.rmaNumber}`,
      actorUserId: input.actorUserId,
    });
  } else {
    await grantStoreCredit({
      tenantId: input.tenantId,
      customerOrgId: returnRequest.order.customerOrgId,
      amount: value,
      type: "REFUND_CREDIT",
      returnId: returnRequest.id,
      orderId: returnRequest.orderId,
      note: `Return RMA-${returnRequest.rmaNumber}`,
      actorUserId: input.actorUserId,
    });
    await reverseEarnForRefund({
      tenantId: input.tenantId,
      orderId: returnRequest.orderId,
      refundedAmount: value,
    });
  }

  await prisma.$transaction(async (tx) => {
    if (input.restock) {
      for (const item of returnRequest.items) {
        const sku = item.orderItem.sku;
        if (sku && sku.trackInventory && !sku.isBundle) {
          await tx.productSKU.update({
            where: { id: sku.id },
            data: { quantityOnHand: { increment: item.quantity } },
          });
          await tx.inventoryAdjustment.create({
            data: {
              tenantId: input.tenantId,
              skuId: sku.id,
              delta: item.quantity,
              reason: "RELEASE",
              orderId: returnRequest.orderId,
              actorUserId: input.actorUserId,
              note: `Return RMA-${returnRequest.rmaNumber} restocked`,
            },
          });
        }
      }
    }
    await tx.return.update({
      where: { id: returnRequest.id },
      data: { status: "COMPLETED" },
    });
    await audit(
      {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        action: "order.return_completed",
        entityType: "Return",
        entityId: returnRequest.id,
        newValue: {
          value: value.toString(),
          resolution: returnRequest.resolution,
          restocked: input.restock,
        },
      },
      tx,
    );
  });

  await sendMail({
    to: returnRequest.order.placedBy.email,
    subject: `Return RMA-${returnRequest.rmaNumber} completed`,
    text: `Your return for order #${returnRequest.order.orderNumber} is complete. $${value.toFixed(2)} has been ${
      returnRequest.resolution === "REFUND"
        ? "refunded to your payment method"
        : "added to your store credit"
    }.`,
    tenantId: input.tenantId,
  });
}
