import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { customerHealth } from "@/server/customer-health";
import {
  Card,
  StatusBadge,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

// Sales console (§32): reps see their assigned accounts; staff with broader
// customer permissions see every account.
export default async function SalesPage() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const seesAll = ctx.can("customers:manage");
  const organizations = await prisma.customerOrganization.findMany({
    where: {
      tenantId: ctx.tenant.id,
      ...(seesAll ? {} : { assignedSalesRepId: ctx.user.id }),
    },
    orderBy: { legalName: "asc" },
  });
  const healthByOrg = new Map(
    await Promise.all(
      organizations.map(
        async (org) =>
          [org.id, await customerHealth(ctx.tenant.id, org.id)] as const,
      ),
    ),
  );

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Sales</h1>
      <p className="text-sm text-slate-500">
        {seesAll
          ? "All customer accounts."
          : "Accounts assigned to you."}
      </p>
      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Customer</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Lifetime</th>
              <th className={thClass}>Trailing 90d</th>
              <th className={thClass}>Orders</th>
              <th className={thClass}>Last order</th>
              <th className={thClass}>Cart items</th>
            </tr>
          </thead>
          <tbody>
            {organizations.map((org) => {
              const health = healthByOrg.get(org.id)!;
              return (
                <tr key={org.id}>
                  <td className={tdClass}>
                    <Link
                      href={`/admin/sales/${org.id}`}
                      className="font-medium underline"
                    >
                      {org.legalName}
                    </Link>
                  </td>
                  <td className={tdClass}>
                    <StatusBadge status={org.status} />
                  </td>
                  <td className={tdClass}>${health.lifetimeSales}</td>
                  <td className={tdClass}>${health.trailing90}</td>
                  <td className={tdClass}>{health.orderCount}</td>
                  <td className={`${tdClass} text-slate-500`}>
                    {health.lastOrderAt?.toISOString().slice(0, 10) ?? "—"}
                  </td>
                  <td className={tdClass}>
                    {health.activeCartValueItems > 0 ? (
                      <span className="text-amber-700">
                        {health.activeCartValueItems} in cart
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
            {organizations.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${tdClass} text-slate-500`}>
                  No accounts assigned to you yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
