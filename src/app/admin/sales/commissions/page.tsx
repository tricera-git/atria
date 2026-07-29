import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import {
  processPayoutsAction,
  setAgentQuotaAction,
  setAgentRateAction,
  setDefaultRateAction,
  setEntryStatusAction,
} from "./actions";

function money(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// Commissions & payouts (design screen 18): accrual stats, ledger with
// pending/paid views, top performers, payout processing, and rate settings.
export default async function CommissionsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; error?: string; paid?: string; total?: string }>;
}) {
  const ctx = await requireTenantStaff("reports:view");
  const params = await searchParams;
  const view = params.view === "paid" ? "paid" : "pending";
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);

  const [tenant, entries, monthAgg, readyAgg, paidYearAgg, agents, staff] =
    await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: ctx.tenant.id } }),
      prisma.commissionEntry.findMany({
        where: {
          tenantId: ctx.tenant.id,
          status: view === "paid" ? "PAID" : { not: "PAID" },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.commissionEntry.aggregate({
        where: { tenantId: ctx.tenant.id, createdAt: { gte: monthStart } },
        _sum: { amount: true },
      }),
      prisma.commissionEntry.aggregate({
        where: { tenantId: ctx.tenant.id, status: "READY" },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.commissionEntry.aggregate({
        where: {
          tenantId: ctx.tenant.id,
          status: "PAID",
          createdAt: { gte: yearStart },
        },
        _sum: { amount: true },
      }),
      prisma.commissionEntry.groupBy({
        by: ["agentUserId"],
        where: { tenantId: ctx.tenant.id, createdAt: { gte: monthStart } },
        _sum: { amount: true },
        orderBy: { _sum: { amount: "desc" } },
        take: 3,
      }),
      prisma.tenantStaffMembership.findMany({
        where: { tenantId: ctx.tenant.id, status: "ACTIVE" },
        include: { user: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);
  const userById = new Map(staff.map((member) => [member.userId, member.user]));
  const orders = entries.length
    ? await prisma.order.findMany({
        where: { id: { in: entries.map((entry) => entry.orderId) } },
        select: { id: true, orderNumber: true },
      })
    : [];
  const orderById = new Map(orders.map((order) => [order.id, order]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">
            Commissions &amp; Payouts
          </h1>
          <p className="mt-1 text-[13px] text-brand-muted">
            Rep-attributed orders accrue commission when paid. Refunds pull
            entries back for review.
          </p>
        </div>
        <form action={processPayoutsAction}>
          <button className={buttonClass}>Process Payouts</button>
        </form>
      </div>
      <ErrorNotice message={params.error} />
      {params.paid ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">
          Payout batch processed — {params.paid} commission
          {params.paid === "1" ? "" : "s"} totalling ${params.total}.
        </div>
      ) : null}

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Accrued this month
          </p>
          <p className="tnum mt-1.5 text-[24px] font-bold">
            {money(Number(monthAgg._sum.amount ?? 0))}
          </p>
          <p className="mt-1 text-[11px] text-brand-faint">
            Calculated from settled orders
          </p>
        </div>
        <div className="rounded-xl border border-brand-line border-l-2 border-l-brand-blue bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Pending payouts
          </p>
          <p className="tnum mt-1.5 text-[24px] font-bold">
            {money(Number(readyAgg._sum.amount ?? 0))}
          </p>
          <p className="mt-1 text-[11px] text-brand-faint">
            {readyAgg._count} entr{readyAgg._count === 1 ? "y" : "ies"} ready
          </p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Paid this year
          </p>
          <p className="tnum mt-1.5 text-[24px] font-bold">
            {money(Number(paidYearAgg._sum.amount ?? 0))}
          </p>
          <p className="mt-1 text-[11px] text-brand-faint">
            Across all sales agents
          </p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Default rate
          </p>
          <form action={setDefaultRateAction} className="mt-1.5 flex items-center gap-1.5">
            <input
              name="ratePct"
              type="number"
              step="0.1"
              min="0"
              max="100"
              defaultValue={Number(tenant.defaultCommissionRatePct)}
              className={`${inputClass} tnum w-20 text-[18px] font-bold`}
            />
            <span className="text-[18px] font-bold">%</span>
            <button className={secondaryButtonClass}>Set</button>
          </form>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        {/* Ledger */}
        <div className="xl:col-span-2">
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[15px] font-bold">Commission Ledger</h2>
              <nav className="flex overflow-hidden rounded-md border border-brand-line text-[12px]">
                <Link
                  href="/admin/sales/commissions"
                  className={`px-3 py-1 ${view === "pending" ? "bg-brand-ink text-white" : "text-brand-muted hover:bg-gray-50"}`}
                >
                  Pending
                </Link>
                <Link
                  href="/admin/sales/commissions?view=paid"
                  className={`px-3 py-1 ${view === "paid" ? "bg-brand-ink text-white" : "text-brand-muted hover:bg-gray-50"}`}
                >
                  Paid
                </Link>
              </nav>
            </div>
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Agent / Order</th>
                  <th className={thClass}>Order total</th>
                  <th className={thClass}>Rate</th>
                  <th className={thClass}>Commission</th>
                  <th className={thClass}>Status</th>
                  {view === "pending" ? <th className={thClass}></th> : null}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const agent = userById.get(entry.agentUserId);
                  const order = orderById.get(entry.orderId);
                  return (
                    <tr key={entry.id}>
                      <td className={tdClass}>
                        <p className="font-semibold">{agent?.name ?? "—"}</p>
                        <p className="text-[11px] text-brand-faint">
                          {order ? (
                            <Link
                              href={`/admin/orders/${entry.orderId}`}
                              className="hover:underline"
                            >
                              #{order.orderNumber}
                            </Link>
                          ) : (
                            "—"
                          )}{" "}
                          · {entry.createdAt.toISOString().slice(0, 10)}
                        </p>
                      </td>
                      <td className={`${tdClass} tnum`}>
                        {money(Number(entry.orderTotal))}
                      </td>
                      <td className={`${tdClass} tnum`}>
                        {Number(entry.ratePct).toFixed(1)}%
                      </td>
                      <td className={`${tdClass} tnum font-bold text-brand-blue`}>
                        {money(Number(entry.amount))}
                      </td>
                      <td className={tdClass}>
                        <StatusBadge status={entry.status.replace(/_/g, " ")} />
                        {entry.note ? (
                          <p className="mt-0.5 max-w-40 text-[10px] text-brand-faint">
                            {entry.note}
                          </p>
                        ) : null}
                      </td>
                      {view === "pending" ? (
                        <td className={tdClass}>
                          <form action={setEntryStatusAction}>
                            <input type="hidden" name="entryId" value={entry.id} />
                            <input
                              type="hidden"
                              name="status"
                              value={entry.status === "READY" ? "ON_HOLD" : "READY"}
                            />
                            <button className="text-[11px] text-brand-muted underline hover:text-brand-ink">
                              {entry.status === "READY" ? "Hold" : "Mark ready"}
                            </button>
                          </form>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`${tdClass} text-brand-muted`}>
                      No {view} commissions.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <Card title="Top performers (this month)">
            <ul className="space-y-3">
              {agents.map((agent) => {
                const user = userById.get(agent.agentUserId);
                return (
                  <li
                    key={agent.agentUserId}
                    className="flex items-center justify-between text-[13px]"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-bg text-[10px] font-bold text-brand-muted">
                        {(user?.name ?? "?")
                          .split(/\s+/)
                          .map((part) => part[0])
                          .slice(0, 2)
                          .join("")
                          .toUpperCase()}
                      </span>
                      <span className="font-medium">{user?.name ?? "—"}</span>
                    </span>
                    <span className="tnum font-bold">
                      {money(Number(agent._sum.amount ?? 0))}
                    </span>
                  </li>
                );
              })}
              {agents.length === 0 ? (
                <li className="text-[13px] text-brand-muted">
                  No commissions accrued yet.
                </li>
              ) : null}
            </ul>
          </Card>

          <Card title="Agent rates">
            <ul className="space-y-2.5">
              {staff.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center justify-between gap-3 text-[13px]"
                >
                  <span className="min-w-0 truncate font-medium">
                    {member.user.name}
                  </span>
                  <span className="flex items-center gap-2">
                    <form action={setAgentRateAction} className="flex items-center gap-1.5">
                      <input type="hidden" name="agentUserId" value={member.userId} />
                      <input
                        name="ratePct"
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        defaultValue={
                          member.commissionRatePct
                            ? Number(member.commissionRatePct)
                            : ""
                        }
                        placeholder={`${Number(tenant.defaultCommissionRatePct)}%`}
                        title="Commission rate %"
                        className={`${inputClass} tnum w-18`}
                      />
                      <button className="text-[11px] text-brand-muted underline hover:text-brand-ink">
                        Set
                      </button>
                    </form>
                    <form action={setAgentQuotaAction} className="flex items-center gap-1.5">
                      <input type="hidden" name="agentUserId" value={member.userId} />
                      <input
                        name="quota"
                        type="number"
                        step="100"
                        min="0"
                        defaultValue={
                          member.monthlyQuota ? Number(member.monthlyQuota) : ""
                        }
                        placeholder="quota $"
                        title="Monthly quota $"
                        className={`${inputClass} tnum w-24`}
                      />
                      <button className="text-[11px] text-brand-muted underline hover:text-brand-ink">
                        Set
                      </button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] text-brand-faint">
              Left: rate % (blank = {Number(tenant.defaultCommissionRatePct)}% default). Right: monthly quota $ for goal tracking.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
