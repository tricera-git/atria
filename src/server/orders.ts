import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { sendMail } from "@/server/mail";
import { setCartItem, getActiveCart } from "@/server/cart";
import { skuVisibilityWhere } from "@/server/catalog-eligibility";
import type { OrderStatus } from "@/generated/prisma/client";

// Customer-visible statuses (§26): internal payment states stay internal.
export const CUSTOMER_VISIBLE_STATUSES: OrderStatus[] = [
  "RECEIVED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

export async function listOrdersForOrg(
  tenantId: string,
  customerOrgId: string,
) {
  return prisma.order.findMany({
    where: {
      tenantId,
      customerOrgId,
      status: { in: CUSTOMER_VISIBLE_STATUSES },
    },
    include: { _count: { select: { items: true } } },
    orderBy: { placedAt: "desc" },
    take: 100,
  });
}

export async function getOrderForOrg(
  tenantId: string,
  customerOrgId: string,
  orderId: string,
) {
  return prisma.order.findFirst({
    where: {
      id: orderId,
      tenantId,
      customerOrgId,
      status: { in: CUSTOMER_VISIBLE_STATUSES },
    },
    include: {
      items: true,
      payments: { include: { paymentMethod: true } },
      statusHistory: { orderBy: { createdAt: "asc" } },
      shipments: {
        orderBy: { shippedAt: "asc" },
        include: {
          items: {
            include: {
              orderItem: true,
              lot: { include: { documents: { where: { isCoa: true } } } },
            },
          },
        },
      },
      cancellationRequests: { orderBy: { createdAt: "desc" } },
      returns: {
        orderBy: { createdAt: "desc" },
        include: { items: { include: { orderItem: true } } },
      },
      refunds: { where: { status: "COMPLETED" } },
    },
  });
}

// Reorder (§26.2): recreate the cart from a previous order at CURRENT
// pricing/eligibility. Unavailable items are skipped and reported.
export async function reorder(
  tenantId: string,
  customerOrgId: string,
  userId: string,
  orderId: string,
): Promise<string[]> {
  const order = await getOrderForOrg(tenantId, customerOrgId, orderId);
  if (!order) throw new Error("Order not found.");
  const skipped: string[] = [];
  for (const item of order.items) {
    if (!item.skuId) {
      skipped.push(item.name);
      continue;
    }
    const visible = await prisma.productSKU.findFirst({
      where: { ...skuVisibilityWhere(tenantId, customerOrgId), id: item.skuId },
    });
    if (!visible) {
      skipped.push(item.name);
      continue;
    }
    const active = await getActiveCart(tenantId, customerOrgId, userId);
    const existing = active.items.find((i) => i.skuId === item.skuId);
    await setCartItem(
      tenantId,
      customerOrgId,
      userId,
      item.skuId,
      (existing?.quantity ?? 0) + item.quantity,
    );
  }
  return skipped;
}

// Staff-side status transitions (basic; full fulfillment tooling is Phase F).
const STAFF_TRANSITIONS: Record<string, OrderStatus[]> = {
  RECEIVED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
};

export async function setOrderStatus(
  tenantId: string,
  orderId: string,
  status: OrderStatus,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: { organization: true, placedBy: true },
    });
    if (!order) throw new Error("Order not found.");
    const allowed = STAFF_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(status)) {
      throw new Error(
        `Cannot move an order from ${order.status} to ${status}.`,
      );
    }
    await tx.order.update({
      where: { id: order.id },
      data: {
        status,
        statusHistory: { create: { status, actorUserId } },
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: `order.${status.toLowerCase()}`,
        entityType: "Order",
        entityId: order.id,
        oldValue: { status: order.status },
        newValue: { status },
      },
      tx,
    );
  });

  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: { placedBy: true },
  });
  if (order && (status === "SHIPPED" || status === "DELIVERED")) {
    await sendMail({
      to: order.placedBy.email,
      subject: `Order #${order.orderNumber} ${status.toLowerCase()}`,
      text: `Your order #${order.orderNumber} is now ${status.toLowerCase()}.`,
      tenantId,
    });
  }
}
