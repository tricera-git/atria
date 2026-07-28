import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import {
  CUSTOMER_ROLE_LABELS,
} from "@/lib/customer-permissions";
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
  addLocationAction,
  inviteUserAction,
  setMemberRoleAction,
} from "../actions";

export default async function OrganizationPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireCustomer();
  const params = await searchParams;
  const canManageUsers = ctx.can("users:manage");
  const canManageLocations = ctx.can("locations:manage");

  const [locations, members, pendingInvitations] = await Promise.all([
    prisma.customerLocation.findMany({
      where: { customerOrgId: ctx.organization.id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.customerMembership.findMany({
      where: { customerOrgId: ctx.organization.id },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.invitation.findMany({
      where: {
        customerOrgId: ctx.organization.id,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    }),
  ]);

  const org = ctx.organization;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Organization</h1>
      <ErrorNotice message={params.error} />

      <Card title="Business details">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
          {[
            ["Legal name", org.legalName],
            ["DBA", org.dba],
            ["EIN", org.ein],
            ["Business type", org.businessType],
            ["NPI", org.npi],
            ["License state", org.licenseState],
            ["Website", org.website],
          ].map(([label, value]) => (
            <div key={label as string}>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                {label}
              </dt>
              <dd className="text-slate-800">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Locations">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Address</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {locations.map((location) => (
              <tr key={location.id}>
                <td className={tdClass}>{location.name}</td>
                <td className={`${tdClass} text-slate-600`}>
                  {[location.address1, location.city, location.state]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </td>
                <td className={tdClass}>
                  <StatusBadge
                    status={location.isActive ? "ACTIVE" : "INACTIVE"}
                  />
                </td>
              </tr>
            ))}
            {locations.length === 0 ? (
              <tr>
                <td colSpan={3} className={`${tdClass} text-slate-500`}>
                  No locations yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {canManageLocations ? (
          <form
            action={addLocationAction}
            className="mt-4 grid max-w-2xl grid-cols-2 gap-3 md:grid-cols-3"
          >
            <input name="name" required placeholder="Location name" className={inputClass} />
            <input name="address1" placeholder="Street address" className={inputClass} />
            <input name="city" placeholder="City" className={inputClass} />
            <input name="state" placeholder="State" className={inputClass} />
            <input name="postalCode" placeholder="ZIP" className={inputClass} />
            <button className={buttonClass}>Add location</button>
          </form>
        ) : null}
      </Card>

      <Card title="Users">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <td className={tdClass}>{member.user.name}</td>
                <td className={tdClass}>{member.user.email}</td>
                <td className={tdClass}>
                  {canManageUsers && member.userId !== ctx.user.id ? (
                    <form action={setMemberRoleAction} className="flex gap-2">
                      <input
                        type="hidden"
                        name="membershipId"
                        value={member.id}
                      />
                      <select
                        name="role"
                        defaultValue={member.role}
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                      >
                        {Object.entries(CUSTOMER_ROLE_LABELS).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                      <button className={secondaryButtonClass}>Set</button>
                    </form>
                  ) : (
                    CUSTOMER_ROLE_LABELS[member.role]
                  )}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={member.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {pendingInvitations.length > 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            Pending invitations:{" "}
            {pendingInvitations.map((i) => i.email).join(", ")}
          </p>
        ) : null}

        {canManageUsers ? (
          <form
            action={inviteUserAction}
            className="mt-4 flex max-w-xl flex-wrap gap-3"
          >
            <input
              name="email"
              type="email"
              required
              placeholder="colleague@company.com"
              className={`${inputClass} flex-1`}
            />
            <select
              name="role"
              defaultValue="PURCHASER"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {Object.entries(CUSTOMER_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button className={buttonClass}>Invite user</button>
          </form>
        ) : null}
      </Card>
    </div>
  );
}
