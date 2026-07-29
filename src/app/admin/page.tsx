import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { StatusDot, buttonClass, secondaryButtonClass } from "@/components/ui";
import { Sparkline } from "@/components/sparkline";

// Operational dashboard in the Atriva design language (design screen 1):
// hero month sales, needs-attention strip, KPI sparkline cards, recent order
// activity, customer milestones — all live tenant data.

const PAID = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

function money(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export default async function AdminDashboard() {
  const ctx = await requireTenantStaff();
  const tenantId = ctx.tenant.id;
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const todayStart = startOfDay(now);
  const eightDaysAgo = startOfDay(new Date(now.getTime() - 7 * 86_400_000));

  const [
    monthAgg,
    lastMonthAgg,
    todayAgg,
    recentOrders,
    weekOrders,
    pendingApplications,
    failedPayments,
    cancellationRequests,
    lowStock,
    milestoneEvents,
  ] = await Promise.all([
    prisma.order.aggregate({
      where: {
        tenantId,
        status: { in: [...PAID] },
        placedAt: { gte: monthStart },
      },
      _sum: { total: true },
    }),
    prisma.order.aggregate({
      where: {
        tenantId,
        status: { in: [...PAID] },
        placedAt: { gte: lastMonthStart, lt: monthStart },
      },
      _sum: { total: true },
    }),
    prisma.order.aggregate({
      where: {
        tenantId,
        status: { in: [...PAID] },
        placedAt: { gte: todayStart },
      },
      _sum: { total: true },
      _count: true,
    }),
    prisma.order.findMany({
      where: { tenantId },
      include: { organization: true },
      orderBy: { placedAt: "desc" },
      take: 5,
    }),
    prisma.order.findMany({
      where: {
        tenantId,
        status: { in: [...PAID] },
        placedAt: { gte: eightDaysAgo },
      },
      select: { total: true, placedAt: true },
    }),
    prisma.application.count({
      where: {
        tenantId,
        status: { in: ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"] },
      },
    }),
    prisma.order.count({
      where: {
        tenantId,
        status: "PAYMENT_FAILED",
        placedAt: { gte: new Date(now.getTime() - 14 * 86_400_000) },
      },
    }),
    prisma.cancellationRequest.count({
      where: { tenantId, status: "REQUESTED" },
    }),
    prisma.productSKU.count({
      where: {
        tenantId,
        status: "ACTIVE",
        trackInventory: true,
        quantityOnHand: { lte: 5 },
      },
    }),
    prisma.outboundEvent.findMany({
      where: {
        tenantId,
        type: { in: ["customer.tier_changed", "customer.approved", "store_credit.created"] },
      },
      orderBy: { occurredAt: "desc" },
      take: 3,
    }),
  ]);

  const monthSales = Number(monthAgg._sum.total ?? 0);
  const lastMonthSales = Number(lastMonthAgg._sum.total ?? 0);
  const monthDelta = lastMonthSales
    ? ((monthSales - lastMonthSales) / lastMonthSales) * 100
    : null;
  const todaySales = Number(todayAgg._sum.total ?? 0);
  const todayOrders = todayAgg._count;
  const monthOrderCount = weekOrders.length;
  const aov =
    monthOrderCount > 0
      ? weekOrders.reduce((sum, order) => sum + Number(order.total), 0) /
        monthOrderCount
      : 0;

  // Last 8 days of sales/order counts for the sparklines
  const dailySales = Array.from({ length: 8 }, () => 0);
  const dailyOrders = Array.from({ length: 8 }, () => 0);
  for (const order of weekOrders) {
    const day = Math.min(
      7,
      Math.floor(
        (startOfDay(order.placedAt).getTime() - eightDaysAgo.getTime()) /
          86_400_000,
      ),
    );
    dailySales[day] += Number(order.total);
    dailyOrders[day] += 1;
  }

  const attention: {
    label: string;
    detail: string;
    href: string;
    tone: string;
  }[] = [
    {
      label: `${pendingApplications} pending application${pendingApplications === 1 ? "" : "s"}`,
      detail: "Awaiting review",
      href: "/admin/applications",
      tone: "bg-blue-50 text-brand-blue",
    },
    {
      label: `${failedPayments} failed payment${failedPayments === 1 ? "" : "s"}`,
      detail: "Last 14 days",
      href: "/admin/orders?filter=problems",
      tone: "bg-red-50 text-brand-red",
    },
    {
      label: `${cancellationRequests} cancellation request${cancellationRequests === 1 ? "" : "s"}`,
      detail: "Awaiting decision",
      href: "/admin/orders",
      tone: "bg-amber-100 text-brand-amber",
    },
    {
      label: `${lowStock} low-stock SKU${lowStock === 1 ? "" : "s"}`,
      detail: "≤ 5 on hand",
      href: "/admin/catalog",
      tone: "bg-amber-100 text-brand-amber",
    },
  ];

  const milestones = milestoneEvents.map((event) => {
    const data = event.data as Record<string, unknown>;
    const when = event.occurredAt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    if (event.type === "customer.tier_changed") {
      return {
        id: event.id,
        title: `Customer moved to ${String(data.toTier ?? "no tier")}`,
        detail: `Tier change · ${when}`,
        tone: "bg-amber-50 text-brand-amber",
      };
    }
    if (event.type === "customer.approved") {
      return {
        id: event.id,
        title: "New customer approved",
        detail: `Application approved · ${when}`,
        tone: "bg-emerald-50 text-brand-green",
      };
    }
    return {
      id: event.id,
      title: `Store credit issued (${money(Number(data.amount ?? 0))})`,
      detail: `Credit · ${when}`,
      tone: "bg-blue-50 text-brand-blue",
    };
  });

  return (
    <div className="space-y-6">
      {/* Hero month sales banner */}
      <section className="flex flex-col items-start justify-between gap-5 rounded-xl border border-brand-line bg-white p-6 md:flex-row md:items-center">
        <div>
          <p className="mb-1.5 text-[12px] font-medium uppercase tracking-wider text-brand-muted">
            Sales this month
          </p>
          <div className="flex items-center gap-3">
            <h1 className="tnum text-[32px] leading-none font-bold">
              {money(monthSales)}
            </h1>
            {monthDelta !== null ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
                  monthDelta >= 0
                    ? "bg-emerald-50 text-brand-green"
                    : "bg-red-50 text-brand-red"
                }`}
              >
                {monthDelta >= 0 ? "▲" : "▼"} {Math.abs(monthDelta).toFixed(1)}%
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-[12px] text-brand-faint">
            vs {money(lastMonthSales)} last month
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/admin/sales" className={buttonClass}>
            Sales console
          </Link>
          <Link href="/admin/orders" className={secondaryButtonClass}>
            View orders
          </Link>
        </div>
      </section>

      {/* Needs-attention strip */}
      <section className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-brand-amber/30 bg-brand-amber/20 sm:grid-cols-2 lg:grid-cols-4">
        {attention.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            className="flex items-center gap-3 bg-[#fef3c7]/40 p-5 transition-colors hover:bg-[#fef3c7]/70"
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[15px] font-bold ${item.tone}`}
            >
              !
            </span>
            <div>
              <p className="tnum text-[13px] font-semibold">{item.label}</p>
              <p className="text-[11px] text-brand-muted">{item.detail}</p>
            </div>
          </Link>
        ))}
      </section>

      {/* KPI sparkline cards */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="mb-3 text-[13px] font-medium">Sales today</p>
          <p className="tnum mb-2 text-[22px] font-bold">{money(todaySales)}</p>
          <Sparkline data={dailySales} color="#10b981" />
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="mb-3 text-[13px] font-medium">Orders today</p>
          <p className="tnum mb-2 text-[22px] font-bold">
            {todayOrders} order{todayOrders === 1 ? "" : "s"}
          </p>
          <Sparkline data={dailyOrders} color="#2563eb" />
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="mb-3 text-[13px] font-medium">
            Avg order value (7 days)
          </p>
          <p className="tnum mb-2 text-[22px] font-bold">{money(aov)}</p>
          <Sparkline
            data={dailySales.map((sales, i) =>
              dailyOrders[i] ? sales / dailyOrders[i] : 0,
            )}
            color="#71717a"
          />
        </div>
      </section>

      {/* Activity + milestones */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="overflow-hidden rounded-xl border border-brand-line bg-white xl:col-span-2">
          <div className="flex items-center justify-between border-b border-brand-line px-6 py-4">
            <h2 className="text-[14px] font-semibold">Recent order activity</h2>
            <Link
              href="/admin/orders"
              className="text-[12px] font-medium text-brand-blue hover:underline"
            >
              View all
            </Link>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-brand-bg/60 text-[10px] uppercase tracking-wider text-brand-faint">
                <th className="px-6 py-3 font-semibold">Order / Customer</th>
                <th className="px-4 py-3 font-semibold">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-line text-[13px]">
              {recentOrders.map((order) => (
                <tr key={order.id} className="transition-colors hover:bg-gray-50/60">
                  <td className="px-6 py-3.5">
                    <Link
                      href={`/admin/orders/${order.id}`}
                      className="block"
                    >
                      <p className="font-medium">#{order.orderNumber}</p>
                      <p className="text-[11px] text-brand-faint">
                        {order.organization.legalName}
                      </p>
                    </Link>
                  </td>
                  <td className="tnum px-4 py-3.5 font-medium">
                    {money(Number(order.total))}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusDot status={order.status.replace(/_/g, " ")} />
                  </td>
                  <td className="px-4 py-3.5 text-[12px] text-brand-muted">
                    {order.placedAt.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </td>
                </tr>
              ))}
              {recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-4 text-brand-muted">
                    No orders yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-brand-line bg-white p-6">
          <h2 className="mb-5 text-[14px] font-semibold">Customer milestones</h2>
          <div className="space-y-5">
            {milestones.map((milestone, index) => (
              <div key={milestone.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${milestone.tone}`}
                  >
                    ★
                  </div>
                  {index < milestones.length - 1 ? (
                    <div className="my-1 h-full w-px bg-brand-line" />
                  ) : null}
                </div>
                <div className="pb-1">
                  <p className="text-[13px] font-medium leading-snug">
                    {milestone.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-brand-faint">
                    {milestone.detail}
                  </p>
                </div>
              </div>
            ))}
            {milestones.length === 0 ? (
              <p className="text-[13px] text-brand-muted">
                Milestones appear here as customers hit tier changes and
                approvals.
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
