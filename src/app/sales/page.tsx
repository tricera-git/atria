import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { customerHealth } from "@/server/customer-health";
import { buttonClass } from "@/components/ui";

// Rep dashboard (design screen 8): MTD sales, accrued commission, active
// accounts, priority account activity, goal progress, and action-required.

const PAID = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

function money(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export default async function SalesDashboard() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [salesAgg, commissionAgg, accounts, membership, failedOrders] =
    await Promise.all([
      prisma.order.aggregate({
        where: {
          tenantId: ctx.tenant.id,
          salesRepId: ctx.user.id,
          status: { in: [...PAID] },
          placedAt: { gte: monthStart },
        },
        _sum: { total: true },
        _count: true,
      }),
      prisma.commissionEntry.aggregate({
        where: {
          tenantId: ctx.tenant.id,
          agentUserId: ctx.user.id,
          createdAt: { gte: monthStart },
        },
        _sum: { amount: true },
      }),
      prisma.customerOrganization.findMany({
        where: { tenantId: ctx.tenant.id, assignedSalesRepId: ctx.user.id },
        include: { tier: true },
        orderBy: { legalName: "asc" },
      }),
      prisma.tenantStaffMembership.findFirst({
        where: { tenantId: ctx.tenant.id, userId: ctx.user.id },
      }),
      prisma.order.findMany({
        where: {
          tenantId: ctx.tenant.id,
          status: "PAYMENT_FAILED",
          organization: { assignedSalesRepId: ctx.user.id },
          placedAt: { gte: new Date(now.getTime() - 14 * 86_400_000) },
        },
        include: { organization: true },
        take: 5,
      }),
    ]);

  const mtdSales = Number(salesAgg._sum.total ?? 0);
  const accrued = Number(commissionAgg._sum.amount ?? 0);
  const quota = membership?.monthlyQuota ? Number(membership.monthlyQuota) : null;
  const attainment = quota ? Math.min(100, (mtdSales / quota) * 100) : null;

  const health = new Map(
    await Promise.all(
      accounts.map(
        async (org) =>
          [org.id, await customerHealth(ctx.tenant.id, org.id)] as const,
      ),
    ),
  );
  const priority = [...accounts].sort((a, b) => {
    const healthA = health.get(a.id)!;
    const healthB = health.get(b.id)!;
    return Number(healthB.lifetimeSales) - Number(healthA.lifetimeSales);
  });
  const dormant = accounts.filter((org) => {
    const h = health.get(org.id)!;
    return (
      !h.lastOrderAt ||
      h.lastOrderAt.getTime() < now.getTime() - 30 * 86_400_000
    );
  });

  return (
    <div className="space-y-6">
      {/* Stat row */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="rounded-xl border border-brand-line border-l-2 border-l-brand-blue bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            My sales (MTD)
          </p>
          <p className="tnum mt-1.5 text-[26px] font-bold">{money(mtdSales)}</p>
          <p className="mt-1 text-[11px] text-brand-faint">
            {salesAgg._count} order{salesAgg._count === 1 ? "" : "s"} this month
          </p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Accrued commission
          </p>
          <p className="tnum mt-1.5 text-[26px] font-bold text-brand-blue">
            {money(accrued)}
          </p>
          <p className="mt-1 text-[11px] text-brand-faint">This month</p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Active accounts
          </p>
          <p className="tnum mt-1.5 text-[26px] font-bold">{accounts.length}</p>
          <p className="mt-1 text-[11px] text-brand-faint">Assigned to you</p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Priority accounts */}
        <div className="overflow-hidden rounded-xl border border-brand-line bg-white xl:col-span-2">
          <div className="flex items-center justify-between border-b border-brand-line px-6 py-4">
            <h2 className="text-[14px] font-semibold">
              Priority account activity
            </h2>
            <Link
              href="/sales/customers"
              className="text-[12px] font-medium text-brand-blue hover:underline"
            >
              View all accounts
            </Link>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-brand-bg/60 text-[10px] uppercase tracking-wider text-brand-faint">
                <th className="px-6 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Last order</th>
                <th className="px-4 py-3 font-semibold">LTV</th>
                <th className="px-4 py-3 font-semibold">Tier</th>
                <th className="px-4 py-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-line text-[13px]">
              {priority.slice(0, 6).map((org) => {
                const h = health.get(org.id)!;
                const inactive =
                  !h.lastOrderAt ||
                  h.lastOrderAt.getTime() < now.getTime() - 30 * 86_400_000;
                return (
                  <tr key={org.id} className="hover:bg-gray-50/60">
                    <td className="px-6 py-3.5 font-medium">{org.legalName}</td>
                    <td
                      className={`px-4 py-3.5 text-[12px] ${inactive ? "font-medium text-brand-red" : "text-brand-muted"}`}
                    >
                      {h.lastOrderAt
                        ? inactive
                          ? "Inactive > 30 days"
                          : h.lastOrderAt.toISOString().slice(0, 10)
                        : "No orders yet"}
                    </td>
                    <td className="tnum px-4 py-3.5 font-medium">
                      {money(Number(h.lifetimeSales))}
                    </td>
                    <td className="px-4 py-3.5">
                      {org.tier ? (
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-blue">
                          {org.tier.name}
                        </span>
                      ) : (
                        <span className="text-brand-faint">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Link
                        href={`/admin/sales/${org.id}`}
                        className={`rounded-md px-3 py-1.5 text-[12px] font-medium ${
                          inactive
                            ? "bg-brand-ink text-white hover:bg-black"
                            : "bg-blue-50 text-brand-blue hover:bg-blue-100"
                        }`}
                      >
                        {inactive ? "Re-engage" : "Quick Order"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {priority.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-4 text-brand-muted">
                    No accounts assigned to you yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {/* Right rail */}
        <div className="space-y-6">
          <div className="rounded-xl border border-brand-line bg-white p-5">
            <h2 className="text-[14px] font-semibold">Monthly goal progress</h2>
            {quota ? (
              <>
                <div className="mt-3 flex items-center justify-between text-[12px]">
                  <span className="text-brand-muted">
                    Target: {money(quota)}
                  </span>
                  <span className="tnum font-bold text-brand-blue">
                    {attainment!.toFixed(0)}%
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-bg">
                  <div
                    className="h-full rounded-full bg-brand-blue"
                    style={{ width: `${attainment}%` }}
                  />
                </div>
                <p className="mt-3 text-[12px] text-brand-muted">
                  {mtdSales >= quota ? (
                    <>You&apos;ve hit your target — nice work.</>
                  ) : (
                    <>
                      You are{" "}
                      <strong className="tnum">{money(quota - mtdSales)}</strong>{" "}
                      away from target.
                    </>
                  )}
                </p>
              </>
            ) : (
              <p className="mt-2 text-[12px] text-brand-muted">
                No monthly quota set — ask an admin to set one on the
                Commissions page.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-brand-line bg-white p-5">
            <h2 className="mb-3 text-[14px] font-semibold">Action required</h2>
            <div className="space-y-2.5">
              {failedOrders.map((order) => (
                <Link
                  key={order.id}
                  href={`/admin/orders/${order.id}`}
                  className="block rounded-lg border border-brand-line bg-brand-bg/50 p-3 hover:border-brand-faint"
                >
                  <p className="text-[13px] font-semibold">Failed payment</p>
                  <p className="text-[11px] text-brand-muted">
                    {order.organization.legalName} · #{order.orderNumber} ·{" "}
                    {money(Number(order.total))}
                  </p>
                </Link>
              ))}
              {dormant.slice(0, 2).map((org) => (
                <Link
                  key={org.id}
                  href={`/admin/sales/${org.id}`}
                  className="block rounded-lg border border-brand-line bg-brand-bg/50 p-3 hover:border-brand-faint"
                >
                  <p className="text-[13px] font-semibold">Dormant account</p>
                  <p className="text-[11px] text-brand-muted">
                    {org.legalName} — no orders in 30+ days
                  </p>
                </Link>
              ))}
              {failedOrders.length === 0 && dormant.length === 0 ? (
                <p className="text-[12px] text-brand-muted">
                  Nothing needs attention right now.
                </p>
              ) : null}
            </div>
          </div>

          <div className="rounded-xl bg-brand-ink p-6 text-white">
            <h2 className="text-[15px] font-bold">Order on Behalf</h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-white/70">
              Place orders for your customers using their specific pricing and
              tier logic.
            </p>
            <Link
              href="/sales/order"
              className={`${buttonClass} mt-4 w-full !bg-white !text-brand-ink hover:!bg-gray-100`}
            >
              Start New Order
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
