import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";

// Order on Behalf (design screen 5): pick the account, then work in that
// customer's console with their pricing/tier logic (rep-attributed).
export default async function OrderOnBehalfPage() {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const seesAll = ctx.can("customers:manage");
  const accounts = await prisma.customerOrganization.findMany({
    where: {
      tenantId: ctx.tenant.id,
      status: "ACTIVE",
      ...(seesAll ? {} : { assignedSalesRepId: ctx.user.id }),
    },
    include: { tier: true },
    orderBy: { legalName: "asc" },
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Order on Behalf</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Choose a customer — you&apos;ll see their catalog and pricing exactly
          as they do, and the order is attributed to you.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {accounts.map((org) => (
          <Link key={org.id} href={`/admin/sales/${org.id}`}>
            <Card className="transition-colors hover:border-brand-faint">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold">
                    {org.legalName}
                  </p>
                  <p className="text-[11px] text-brand-faint">
                    {org.businessType ?? "—"}
                  </p>
                </div>
                {org.tier ? (
                  <span className="shrink-0 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-blue">
                    {org.tier.name}
                  </span>
                ) : null}
              </div>
            </Card>
          </Link>
        ))}
        {accounts.length === 0 ? (
          <p className="text-[13px] text-brand-muted sm:col-span-2">
            No active accounts assigned to you.
          </p>
        ) : null}
      </div>
    </div>
  );
}
