import { notFound } from "next/navigation";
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
import {
  addDomainAction,
  bootstrapStaffAction,
  loginAsStaffAction,
} from "../actions";

export default async function TenantDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requirePlatformAdmin();
  const { id } = await params;
  const query = await searchParams;
  const tenant = await prisma.tenant.findUnique({
    where: { id },
    include: {
      domains: true,
      staffMemberships: { include: { user: true, role: true } },
    },
  });
  if (!tenant) notFound();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-[22px] font-bold tracking-tight">{tenant.name}</h1>
        <StatusBadge status={tenant.status} />
        <code className="text-xs text-slate-500">{tenant.slug}</code>
      </div>
      <ErrorNotice message={query.error} />

      <Card title="Domains">
        <ul className="mb-3 space-y-1 text-sm">
          <li className="text-slate-500">
            <code>{tenant.slug}.localhost:3000</code> (development)
          </li>
          {tenant.domains.map((domain) => (
            <li key={domain.id}>
              <code>{domain.domain}</code>
              {domain.verifiedAt ? null : (
                <span className="ml-2 text-xs text-amber-600">unverified</span>
              )}
            </li>
          ))}
        </ul>
        <form action={addDomainAction} className="flex max-w-md gap-3">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <input
            name="domain"
            required
            placeholder="order.example.com"
            className={inputClass}
          />
          <button className={buttonClass}>Add</button>
        </form>
      </Card>

      <Card title="Staff">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Status</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {tenant.staffMemberships.map((membership) => (
              <tr key={membership.id}>
                <td className={tdClass}>{membership.user.name}</td>
                <td className={tdClass}>{membership.user.email}</td>
                <td className={tdClass}>{membership.role.name}</td>
                <td className={tdClass}>
                  <StatusBadge status={membership.status} />
                </td>
                <td className={tdClass}>
                  {membership.status === "ACTIVE" ? (
                    <form action={loginAsStaffAction}>
                      <input
                        type="hidden"
                        name="membershipId"
                        value={membership.id}
                      />
                      <button
                        className={secondaryButtonClass}
                        title="Signs you in as this user on the tenant site. Audited; ends the user's current session."
                      >
                        Log in as
                      </button>
                    </form>
                  ) : null}
                </td>
              </tr>
            ))}
            {tenant.staffMemberships.length === 0 ? (
              <tr>
                <td className={`${tdClass} text-slate-500`} colSpan={5}>
                  No staff yet — bootstrap a Super Admin below.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Bootstrap tenant Super Admin">
        <form action={bootstrapStaffAction} className="grid max-w-xl gap-3">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <input name="name" required placeholder="Full name" className={inputClass} />
          <input
            name="email"
            type="email"
            required
            placeholder="Email"
            className={inputClass}
          />
          <input
            name="password"
            type="password"
            placeholder="Initial password (optional — magic link works too)"
            className={inputClass}
          />
          <button className={buttonClass}>Add Super Admin</button>
        </form>
      </Card>
    </div>
  );
}
