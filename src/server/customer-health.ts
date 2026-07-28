import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { storeCreditBalance } from "@/server/store-credit";
import { loyaltyBalance } from "@/server/loyalty";

// Customer health metrics (codex §42) — practical, on-demand aggregates.

const PAID_STATUSES = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

export interface CustomerHealth {
  lifetimeSales: string;
  orderCount: number;
  averageOrderValue: string;
  lastOrderAt: Date | null;
  trailing30: string;
  trailing90: string;
  trailing365: string;
  creditBalance: string;
  loyaltyBalance: string;
  openCancellations: number;
  activeCartValueItems: number;
}

async function spendSince(
  tenantId: string,
  customerOrgId: string,
  days?: number,
): Promise<Prisma.Decimal> {
  const aggregate = await prisma.order.aggregate({
    where: {
      tenantId,
      customerOrgId,
      status: { in: [...PAID_STATUSES] },
      ...(days
        ? { placedAt: { gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } }
        : {}),
    },
    _sum: { total: true },
  });
  return aggregate._sum.total ?? new Prisma.Decimal(0);
}

export async function customerHealth(
  tenantId: string,
  customerOrgId: string,
): Promise<CustomerHealth> {
  const [
    lifetime,
    trailing30,
    trailing90,
    trailing365,
    orderStats,
    lastOrder,
    credit,
    loyalty,
    openCancellations,
    activeCartItems,
  ] = await Promise.all([
    spendSince(tenantId, customerOrgId),
    spendSince(tenantId, customerOrgId, 30),
    spendSince(tenantId, customerOrgId, 90),
    spendSince(tenantId, customerOrgId, 365),
    prisma.order.count({
      where: {
        tenantId,
        customerOrgId,
        status: { in: [...PAID_STATUSES] },
      },
    }),
    prisma.order.findFirst({
      where: {
        tenantId,
        customerOrgId,
        status: { in: [...PAID_STATUSES] },
      },
      orderBy: { placedAt: "desc" },
      select: { placedAt: true },
    }),
    storeCreditBalance(tenantId, customerOrgId),
    loyaltyBalance(tenantId, customerOrgId),
    prisma.cancellationRequest.count({
      where: { tenantId, status: "REQUESTED", order: { customerOrgId } },
    }),
    prisma.cartItem.count({
      where: { cart: { tenantId, customerOrgId, status: "ACTIVE" } },
    }),
  ]);

  const averageOrderValue =
    orderStats > 0 ? lifetime.div(orderStats).toDecimalPlaces(2) : new Prisma.Decimal(0);

  return {
    lifetimeSales: lifetime.toFixed(2),
    orderCount: orderStats,
    averageOrderValue: averageOrderValue.toFixed(2),
    lastOrderAt: lastOrder?.placedAt ?? null,
    trailing30: trailing30.toFixed(2),
    trailing90: trailing90.toFixed(2),
    trailing365: trailing365.toFixed(2),
    creditBalance: Number(credit).toFixed(2),
    loyaltyBalance: Number(loyalty).toFixed(2),
    openCancellations,
    activeCartValueItems: activeCartItems,
  };
}
