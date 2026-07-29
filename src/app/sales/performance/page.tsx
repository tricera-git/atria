import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Sparkline } from "@/components/sparkline";
import { Card, tableClass, tdClass, thClass } from "@/components/ui";

const PAID = ["RECEIVED", "SHIPPED", "DELIVERED"] as const;

function money(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// Performance: the rep's trailing six months against quota.
export default async function PerformancePage() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const now = new Date();
  const months: { label: string; from: Date; to: Date }[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    months.push({
      label: from.toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
      from,
      to,
    });
  }

  const [membership, ...monthAggs] = await Promise.all([
    prisma.tenantStaffMembership.findFirst({
      where: { tenantId: ctx.tenant.id, userId: ctx.user.id },
    }),
    ...months.map((month) =>
      prisma.order.aggregate({
        where: {
          tenantId: ctx.tenant.id,
          salesRepId: ctx.user.id,
          status: { in: [...PAID] },
          placedAt: { gte: month.from, lt: month.to },
        },
        _sum: { total: true },
        _count: true,
      }),
    ),
  ]);
  const quota = membership?.monthlyQuota ? Number(membership.monthlyQuota) : null;
  const rows = months.map((month, index) => {
    const revenue = Number(monthAggs[index]._sum.total ?? 0);
    const orders = monthAggs[index]._count;
    return {
      label: month.label,
      revenue,
      orders,
      aov: orders ? revenue / orders : 0,
      attainment: quota ? (revenue / quota) * 100 : null,
    };
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Performance</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Your attributed sales over the last six months
          {quota ? ` against a ${money(quota)} monthly quota` : ""}.
        </p>
      </div>

      <Card>
        <Sparkline
          data={rows.map((row) => row.revenue)}
          color="#2563eb"
          height={64}
        />
        <table className={`${tableClass} mt-4`}>
          <thead>
            <tr>
              <th className={thClass}>Month</th>
              <th className={`${thClass} text-right`}>Revenue</th>
              <th className={`${thClass} text-right`}>Orders</th>
              <th className={`${thClass} text-right`}>AOV</th>
              {quota ? <th className={`${thClass} text-right`}>Attainment</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td className={`${tdClass} font-medium`}>{row.label}</td>
                <td className={`${tdClass} tnum text-right`}>
                  {money(row.revenue)}
                </td>
                <td className={`${tdClass} tnum text-right`}>{row.orders}</td>
                <td className={`${tdClass} tnum text-right`}>{money(row.aov)}</td>
                {quota ? (
                  <td
                    className={`${tdClass} tnum text-right font-medium ${
                      (row.attainment ?? 0) >= 100
                        ? "text-brand-green"
                        : "text-brand-ink"
                    }`}
                  >
                    {row.attainment!.toFixed(0)}%
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
