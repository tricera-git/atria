import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/server/context";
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
import { createTenantAction, setTenantStatusAction } from "./actions";

export default async function TenantsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requirePlatformAdmin();
  const params = await searchParams;
  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      domains: true,
      _count: { select: { staffMemberships: true } },
    },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Tenants</h1>
      <ErrorNotice message={params.error} />

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Slug</th>
              <th className={thClass}>Domains</th>
              <th className={thClass}>Staff</th>
              <th className={thClass}>Status</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {tenants.map((tenant) => (
              <tr key={tenant.id}>
                <td className={tdClass}>
                  <Link
                    href={`/platform/tenants/${tenant.id}`}
                    className="font-medium text-slate-900 underline"
                  >
                    {tenant.name}
                  </Link>
                </td>
                <td className={tdClass}>
                  <code className="text-xs">{tenant.slug}</code>
                </td>
                <td className={tdClass}>
                  {tenant.domains.length
                    ? tenant.domains.map((d) => d.domain).join(", ")
                    : "—"}
                </td>
                <td className={tdClass}>{tenant._count.staffMemberships}</td>
                <td className={tdClass}>
                  <StatusBadge status={tenant.status} />
                </td>
                <td className={tdClass}>
                  <form action={setTenantStatusAction}>
                    <input type="hidden" name="tenantId" value={tenant.id} />
                    <input
                      type="hidden"
                      name="status"
                      value={tenant.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}
                    />
                    <button className={secondaryButtonClass}>
                      {tenant.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {tenants.length === 0 ? (
              <tr>
                <td className={`${tdClass} text-slate-500`} colSpan={6}>
                  No tenants yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Create tenant">
        <form action={createTenantAction} className="flex max-w-xl gap-3">
          <input
            name="name"
            required
            placeholder="Tenant name"
            className={inputClass}
          />
          <input
            name="slug"
            required
            placeholder="slug (e.g. fyf-medical)"
            className={inputClass}
          />
          <button className={buttonClass}>Create</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          In development the tenant is reachable at{" "}
          <code>&lt;slug&gt;.localhost:3000</code>. Custom domains can be added
          on the tenant page.
        </p>
      </Card>
    </div>
  );
}
