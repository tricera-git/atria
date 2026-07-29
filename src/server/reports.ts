import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";

// Phase I reporting. Every report returns plain rows so the report pages and
// the CSV export routes share one implementation. Revenue counts paid orders
// (RECEIVED/SHIPPED/DELIVERED) by placedAt.

const PAID = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

export interface Period {
  from: Date;
  to: Date;
  days: number;
}

export function resolvePeriod(daysParam?: string): Period {
  const days = Math.min(730, Math.max(1, Number(daysParam) || 30));
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  return { from, to, days };
}

function paidOrdersWhere(tenantId: string, period: Period) {
  return {
    tenantId,
    status: { in: [...PAID] },
    placedAt: { gte: period.from, lte: period.to },
  };
}

// ── 1. Sales overview ────────────────────────────────────────────────────────

export async function salesOverview(tenantId: string, period: Period) {
  const [orders, previousAgg] = await Promise.all([
    prisma.order.findMany({
      where: paidOrdersWhere(tenantId, period),
      select: { total: true, placedAt: true },
      orderBy: { placedAt: "asc" },
    }),
    prisma.order.aggregate({
      where: {
        tenantId,
        status: { in: [...PAID] },
        placedAt: {
          gte: new Date(period.from.getTime() - period.days * 86_400_000),
          lt: period.from,
        },
      },
      _sum: { total: true },
      _count: true,
    }),
  ]);

  const byDay = new Map<string, { revenue: number; orders: number }>();
  for (const order of orders) {
    const key = order.placedAt.toISOString().slice(0, 10);
    const bucket = byDay.get(key) ?? { revenue: 0, orders: 0 };
    bucket.revenue += Number(order.total);
    bucket.orders += 1;
    byDay.set(key, bucket);
  }
  const rows = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, bucket]) => ({
      date,
      revenue: bucket.revenue,
      orders: bucket.orders,
      aov: bucket.orders ? bucket.revenue / bucket.orders : 0,
    }));
  const revenue = orders.reduce((sum, order) => sum + Number(order.total), 0);
  return {
    rows,
    totals: {
      revenue,
      orders: orders.length,
      aov: orders.length ? revenue / orders.length : 0,
    },
    previous: {
      revenue: Number(previousAgg._sum.total ?? 0),
      orders: previousAgg._count,
    },
  };
}

// ── 2. Sales by customer ─────────────────────────────────────────────────────

export async function salesByCustomer(tenantId: string, period: Period) {
  const grouped = await prisma.order.groupBy({
    by: ["customerOrgId"],
    where: paidOrdersWhere(tenantId, period),
    _sum: { total: true },
    _count: true,
    _max: { placedAt: true },
    orderBy: { _sum: { total: "desc" } },
  });
  const orgs = await prisma.customerOrganization.findMany({
    where: { id: { in: grouped.map((g) => g.customerOrgId) } },
    include: { tier: true },
  });
  const orgById = new Map(orgs.map((org) => [org.id, org]));
  return grouped.map((group) => {
    const org = orgById.get(group.customerOrgId);
    const revenue = Number(group._sum.total ?? 0);
    return {
      orgId: group.customerOrgId,
      customer: org?.legalName ?? "—",
      tier: org?.tier?.name ?? "—",
      status: org?.status ?? "—",
      revenue,
      orders: group._count,
      aov: group._count ? revenue / group._count : 0,
      lastOrderAt: group._max.placedAt?.toISOString().slice(0, 10) ?? "—",
    };
  });
}

// ── 3. Sales by product ──────────────────────────────────────────────────────

export async function salesByProduct(tenantId: string, period: Period) {
  const items = await prisma.orderItem.findMany({
    where: { order: paidOrdersWhere(tenantId, period) },
    include: { sku: { include: { family: true } } },
  });
  const bySku = new Map<
    string,
    {
      skuCode: string;
      name: string;
      family: string;
      units: number;
      revenue: number;
      standardRevenue: number;
    }
  >();
  for (const item of items) {
    const key = item.skuCode;
    const snapshot = item.priceSnapshot as { standardPrice?: string } | null;
    const standardUnit = Number(snapshot?.standardPrice ?? item.unitPrice);
    const bucket = bySku.get(key) ?? {
      skuCode: item.skuCode,
      name: item.name,
      family: item.sku?.family?.name ?? "—",
      units: 0,
      revenue: 0,
      standardRevenue: 0,
    };
    bucket.units += item.quantity;
    bucket.revenue += Number(item.lineTotal);
    bucket.standardRevenue += standardUnit * item.quantity;
    bySku.set(key, bucket);
  }
  return [...bySku.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .map((row) => ({
      ...row,
      avgUnit: row.units ? row.revenue / row.units : 0,
      discountGiven: Math.max(0, row.standardRevenue - row.revenue),
    }));
}

// ── 4. Financial & program liability ─────────────────────────────────────────

export async function financialLiability(tenantId: string, period: Period) {
  const [credit, loyaltyRows, loyaltyConfig, commissions, refunds] =
    await Promise.all([
      prisma.storeCreditLedger.aggregate({
        where: { tenantId },
        _sum: { amount: true },
      }),
      prisma.loyaltyLedger.aggregate({
        where: {
          tenantId,
          type: "EARN",
          expiresAt: { gt: new Date() },
          remaining: { gt: 0 },
        },
        _sum: { remaining: true },
      }),
      prisma.loyaltyConfig.findUnique({ where: { tenantId } }),
      prisma.commissionEntry.groupBy({
        by: ["status"],
        where: { tenantId },
        _sum: { amount: true },
      }),
      prisma.refund.aggregate({
        where: {
          tenantId,
          status: "COMPLETED",
          createdAt: { gte: period.from, lte: period.to },
        },
        _sum: { amount: true },
        _count: true,
      }),
    ]);
  const points = Number(loyaltyRows._sum.remaining ?? 0);
  const redemptionRate = Number(loyaltyConfig?.redemptionRate ?? 0.01);
  const commissionByStatus = new Map(
    commissions.map((row) => [row.status, Number(row._sum.amount ?? 0)]),
  );
  return {
    storeCreditOutstanding: Number(credit._sum.amount ?? 0),
    loyaltyPointsOutstanding: points,
    loyaltyLiabilityValue: points * redemptionRate,
    commissionsReady: commissionByStatus.get("READY") ?? 0,
    commissionsOnHold: commissionByStatus.get("ON_HOLD") ?? 0,
    commissionsPaid: commissionByStatus.get("PAID") ?? 0,
    refundsPeriod: Number(refunds._sum.amount ?? 0),
    refundsCount: refunds._count,
  };
}

// ── 5. Commissions report ────────────────────────────────────────────────────

export async function commissionsReport(tenantId: string, period: Period) {
  const entries = await prisma.commissionEntry.findMany({
    where: {
      tenantId,
      createdAt: { gte: period.from, lte: period.to },
    },
    orderBy: { createdAt: "desc" },
  });
  const orders = await prisma.order.findMany({
    where: { id: { in: entries.map((entry) => entry.orderId) } },
    select: { id: true, orderNumber: true },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(entries.map((entry) => entry.agentUserId))] } },
  });
  const orderById = new Map(orders.map((order) => [order.id, order.orderNumber]));
  const userById = new Map(users.map((user) => [user.id, user.name]));
  return entries.map((entry) => ({
    date: entry.createdAt.toISOString().slice(0, 10),
    agent: userById.get(entry.agentUserId) ?? "—",
    orderNumber: orderById.get(entry.orderId) ?? 0,
    orderTotal: Number(entry.orderTotal),
    ratePct: Number(entry.ratePct),
    amount: Number(entry.amount),
    status: entry.status,
  }));
}

// ── 6. Sales reps to plan (quota) ────────────────────────────────────────────

export async function repsToPlan(tenantId: string) {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const staff = await prisma.tenantStaffMembership.findMany({
    where: { tenantId, status: "ACTIVE" },
    include: { user: true },
  });
  const rows = [];
  for (const member of staff) {
    const [salesAgg, commissionAgg, accountCount] = await Promise.all([
      prisma.order.aggregate({
        where: {
          tenantId,
          salesRepId: member.userId,
          status: { in: [...PAID] },
          placedAt: { gte: monthStart },
        },
        _sum: { total: true },
        _count: true,
      }),
      prisma.commissionEntry.aggregate({
        where: {
          tenantId,
          agentUserId: member.userId,
          createdAt: { gte: monthStart },
        },
        _sum: { amount: true },
      }),
      prisma.customerOrganization.count({
        where: { tenantId, assignedSalesRepId: member.userId },
      }),
    ]);
    const mtdSales = Number(salesAgg._sum.total ?? 0);
    const quota = member.monthlyQuota ? Number(member.monthlyQuota) : null;
    if (!quota && mtdSales === 0 && accountCount === 0) continue; // not a rep
    rows.push({
      userId: member.userId,
      rep: member.user.name,
      accounts: accountCount,
      mtdSales,
      mtdOrders: salesAgg._count,
      quota,
      attainmentPct: quota ? (mtdSales / quota) * 100 : null,
      accruedCommission: Number(commissionAgg._sum.amount ?? 0),
    });
  }
  return rows.sort((a, b) => b.mtdSales - a.mtdSales);
}

// ── 7. Customer activation ───────────────────────────────────────────────────

export async function customerActivation(tenantId: string, period: Period) {
  const orgs = await prisma.customerOrganization.findMany({
    where: { tenantId, createdAt: { gte: period.from } },
    orderBy: { createdAt: "desc" },
  });
  const rows = [];
  for (const org of orgs) {
    const firstOrder = await prisma.order.findFirst({
      where: { tenantId, customerOrgId: org.id, status: { in: [...PAID] } },
      orderBy: { placedAt: "asc" },
    });
    const anchor = org.approvedAt ?? org.createdAt;
    rows.push({
      orgId: org.id,
      customer: org.legalName,
      created: org.createdAt.toISOString().slice(0, 10),
      approved: org.approvedAt?.toISOString().slice(0, 10) ?? "—",
      firstOrder: firstOrder?.placedAt.toISOString().slice(0, 10) ?? "—",
      daysToFirstOrder: firstOrder
        ? Math.max(
            0,
            Math.round(
              (firstOrder.placedAt.getTime() - anchor.getTime()) / 86_400_000,
            ),
          )
        : null,
      activated: Boolean(firstOrder),
      status: org.status,
    });
  }
  return rows;
}

// ── 8. Abandoned carts ───────────────────────────────────────────────────────

export async function abandonedCarts(tenantId: string, idleHours = 24) {
  const cutoff = new Date(Date.now() - idleHours * 3_600_000);
  const carts = await prisma.cart.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      updatedAt: { lte: cutoff },
      items: { some: {} },
    },
    include: {
      organization: true,
      items: { include: { sku: true } },
    },
    orderBy: { updatedAt: "asc" },
  });
  const repIds = [
    ...new Set(
      carts
        .map((cart) => cart.organization.assignedSalesRepId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const reps = repIds.length
    ? await prisma.user.findMany({ where: { id: { in: repIds } } })
    : [];
  const repById = new Map(reps.map((rep) => [rep.id, rep.name]));
  return carts.map((cart) => ({
    cartId: cart.id,
    orgId: cart.customerOrgId,
    customer: cart.organization.legalName,
    items: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    estValue: cart.items.reduce(
      (sum, item) =>
        sum + Number(item.sku.basePrice ?? new Prisma.Decimal(0)) * item.quantity,
      0,
    ),
    ageHours: Math.floor((Date.now() - cart.updatedAt.getTime()) / 3_600_000),
    rep: cart.organization.assignedSalesRepId
      ? (repById.get(cart.organization.assignedSalesRepId) ?? "—")
      : "—",
  }));
}

// ── Unified runner (report pages + CSV export share this) ────────────────────

export async function runReport(
  key: string,
  tenantId: string,
  period: Period,
): Promise<Record<string, unknown>[]> {
  switch (key) {
    case "sales-overview":
      return (await salesOverview(tenantId, period)).rows;
    case "sales-by-customer":
      return salesByCustomer(tenantId, period);
    case "sales-by-product":
      return salesByProduct(tenantId, period);
    case "financial-liability": {
      const data = await financialLiability(tenantId, period);
      return [
        {
          metric: "Store credit outstanding",
          value: data.storeCreditOutstanding,
          detail: "Redeemable against future orders",
        },
        {
          metric: "Loyalty liability",
          value: data.loyaltyLiabilityValue,
          detail: `${data.loyaltyPointsOutstanding.toFixed(0)} unexpired points`,
        },
        {
          metric: "Commissions ready",
          value: data.commissionsReady,
          detail: "Awaiting payout",
        },
        {
          metric: "Commissions on hold",
          value: data.commissionsOnHold,
          detail: "Needs review",
        },
        {
          metric: "Commissions paid (all time)",
          value: data.commissionsPaid,
          detail: "",
        },
        {
          metric: "Refunds (period)",
          value: data.refundsPeriod,
          detail: `${data.refundsCount} refund${data.refundsCount === 1 ? "" : "s"}`,
        },
      ];
    }
    case "commissions":
      return commissionsReport(tenantId, period);
    case "reps-to-plan":
      return repsToPlan(tenantId);
    case "customer-activation":
      return customerActivation(tenantId, period);
    case "abandoned-carts":
      return abandonedCarts(tenantId);
    default:
      throw new Error(`Unknown report "${key}".`);
  }
}
