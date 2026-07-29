import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { inviteCustomerAction } from "./actions";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; invited?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const canManage = ctx.can("customers:manage");
  const organizations = await prisma.customerOrganization.findMany({
    where: { tenantId: ctx.tenant.id },
    include: {
      _count: { select: { memberships: true, locations: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Customers</h1>
      <ErrorNotice message={params.error} />
      {params.invited ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Invitation sent.
        </div>
      ) : null}

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Organization</th>
              <th className={thClass}>Type</th>
              <th className={thClass}>Users</th>
              <th className={thClass}>Locations</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Onboarding</th>
            </tr>
          </thead>
          <tbody>
            {organizations.map((org) => (
              <tr key={org.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/customers/${org.id}`}
                    className="font-medium underline"
                  >
                    {org.legalName}
                  </Link>
                  {org.dba ? (
                    <span className="ml-2 text-xs text-slate-500">
                      dba {org.dba}
                    </span>
                  ) : null}
                </td>
                <td className={`${tdClass} text-slate-600`}>
                  {org.businessType ?? "—"}
                </td>
                <td className={tdClass}>{org._count.memberships}</td>
                <td className={tdClass}>{org._count.locations}</td>
                <td className={tdClass}>
                  <StatusBadge status={org.status} />
                </td>
                <td className={`${tdClass} text-slate-600`}>
                  {org.onboardingComplete ? "complete" : "incomplete"}
                </td>
              </tr>
            ))}
            {organizations.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No customers yet — approve an application or send an
                  invitation.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      {canManage ? (
        <Card title="Invite a customer (fast-track)">
          <form
            action={inviteCustomerAction}
            className="flex max-w-2xl flex-wrap gap-3"
          >
            <input
              name="orgName"
              required
              placeholder="Organization name"
              className={`${inputClass} flex-1`}
            />
            <input
              name="email"
              type="email"
              required
              placeholder="owner@company.com"
              className={`${inputClass} flex-1`}
            />
            <button className={buttonClass}>Send invitation</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            Invited customers get storefront access immediately but must still
            complete required onboarding data and accept terms before ordering.
            Inviting many customers?{" "}
            <Link href="/admin/customers/bulk-invite" className="underline">
              Bulk upload a CSV
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </div>
  );
}
