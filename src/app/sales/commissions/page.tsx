import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";

function money(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// My Commissions: the rep's read-only view of their ledger.
export default async function MyCommissionsPage() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const entries = await prisma.commissionEntry.findMany({
    where: { tenantId: ctx.tenant.id, agentUserId: ctx.user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const orders = await prisma.order.findMany({
    where: { id: { in: entries.map((entry) => entry.orderId) } },
    select: { id: true, orderNumber: true },
  });
  const orderById = new Map(orders.map((order) => [order.id, order.orderNumber]));
  const totals = {
    pending: entries
      .filter((entry) => entry.status !== "PAID")
      .reduce((sum, entry) => sum + Number(entry.amount), 0),
    paid: entries
      .filter((entry) => entry.status === "PAID")
      .reduce((sum, entry) => sum + Number(entry.amount), 0),
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">My Commissions</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Accrued on your attributed orders when payment settles.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-6">
        <div className="rounded-xl border border-brand-line border-l-2 border-l-brand-blue bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Pending
          </p>
          <p className="tnum mt-1.5 text-[24px] font-bold">
            {money(totals.pending)}
          </p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white p-5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
            Paid out
          </p>
          <p className="tnum mt-1.5 text-[24px] font-bold">{money(totals.paid)}</p>
        </div>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Order</th>
              <th className={`${thClass} text-right`}>Order total</th>
              <th className={`${thClass} text-right`}>Rate</th>
              <th className={`${thClass} text-right`}>Commission</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className={tdClass}>
                  <span className="font-medium">
                    #{orderById.get(entry.orderId) ?? "—"}
                  </span>
                  <span className="ml-2 text-[11px] text-brand-faint">
                    {entry.createdAt.toISOString().slice(0, 10)}
                  </span>
                </td>
                <td className={`${tdClass} tnum text-right`}>
                  {money(Number(entry.orderTotal))}
                </td>
                <td className={`${tdClass} tnum text-right`}>
                  {Number(entry.ratePct).toFixed(1)}%
                </td>
                <td className={`${tdClass} tnum text-right font-bold text-brand-blue`}>
                  {money(Number(entry.amount))}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={entry.status.replace(/_/g, " ")} />
                </td>
              </tr>
            ))}
            {entries.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-brand-muted`}>
                  No commissions yet — they accrue when your attributed orders
                  are paid.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
