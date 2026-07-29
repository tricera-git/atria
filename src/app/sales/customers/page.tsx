import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { customerHealth } from "@/server/customer-health";
import { Card, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";

// My Customers: the rep's book of business with health signals.
export default async function MyCustomersPage() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const organizations = await prisma.customerOrganization.findMany({
    where: { tenantId: ctx.tenant.id, assignedSalesRepId: ctx.user.id },
    include: { tier: true },
    orderBy: { legalName: "asc" },
  });
  const health = new Map(
    await Promise.all(
      organizations.map(
        async (org) =>
          [org.id, await customerHealth(ctx.tenant.id, org.id)] as const,
      ),
    ),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">My Customers</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Accounts assigned to you, with lifetime and trailing performance.
        </p>
      </div>
      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Customer</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Tier</th>
              <th className={thClass}>Lifetime</th>
              <th className={thClass}>Trailing 90d</th>
              <th className={thClass}>Last order</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {organizations.map((org) => {
              const h = health.get(org.id)!;
              return (
                <tr key={org.id}>
                  <td className={`${tdClass} font-medium`}>{org.legalName}</td>
                  <td className={tdClass}>
                    <StatusBadge status={org.status} />
                  </td>
                  <td className={tdClass}>{org.tier?.name ?? "—"}</td>
                  <td className={`${tdClass} tnum`}>${h.lifetimeSales}</td>
                  <td className={`${tdClass} tnum`}>${h.trailing90}</td>
                  <td className={`${tdClass} text-brand-muted`}>
                    {h.lastOrderAt?.toISOString().slice(0, 10) ?? "—"}
                  </td>
                  <td className={tdClass}>
                    <Link
                      href={`/admin/sales/${org.id}`}
                      className="text-[12px] font-medium text-brand-blue hover:underline"
                    >
                      Open console
                    </Link>
                  </td>
                </tr>
              );
            })}
            {organizations.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${tdClass} text-brand-muted`}>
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
