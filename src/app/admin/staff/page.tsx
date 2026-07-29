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
  addStaffAction,
  setStaffRoleAction,
  setStaffStatusAction,
} from "../actions";

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const canManage = ctx.can("staff:manage");

  const [staff, roles] = await Promise.all([
    prisma.tenantStaffMembership.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { user: true, role: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.staffRole.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Staff</h1>
      <ErrorNotice message={params.error} />

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Overrides</th>
              <th className={thClass}>Status</th>
              {canManage ? <th className={thClass}></th> : null}
            </tr>
          </thead>
          <tbody>
            {staff.map((membership) => (
              <tr key={membership.id}>
                <td className={tdClass}>{membership.user.name}</td>
                <td className={tdClass}>{membership.user.email}</td>
                <td className={tdClass}>
                  {canManage ? (
                    <form action={setStaffRoleAction} className="flex gap-2">
                      <input
                        type="hidden"
                        name="membershipId"
                        value={membership.id}
                      />
                      <select
                        name="roleId"
                        defaultValue={membership.roleId}
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                      >
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.name}
                          </option>
                        ))}
                      </select>
                      <button className={secondaryButtonClass}>Set</button>
                    </form>
                  ) : (
                    membership.role.name
                  )}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {membership.permissionGrants.length ||
                  membership.permissionRevokes.length ? (
                    <>
                      {membership.permissionGrants.map((g) => `+${g}`).join(" ")}{" "}
                      {membership.permissionRevokes
                        .map((r) => `−${r}`)
                        .join(" ")}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={membership.status} />
                </td>
                {canManage ? (
                  <td className={tdClass}>
                    <form action={setStaffStatusAction}>
                      <input
                        type="hidden"
                        name="membershipId"
                        value={membership.id}
                      />
                      <input
                        type="hidden"
                        name="status"
                        value={
                          membership.status === "ACTIVE"
                            ? "SUSPENDED"
                            : "ACTIVE"
                        }
                      />
                      <button className={secondaryButtonClass}>
                        {membership.status === "ACTIVE"
                          ? "Suspend"
                          : "Reactivate"}
                      </button>
                    </form>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {canManage ? (
        <Card title="Add staff member">
          <form action={addStaffAction} className="grid max-w-xl gap-3">
            <input
              name="name"
              required
              placeholder="Full name"
              className={inputClass}
            />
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
              placeholder="Initial password (optional)"
              className={inputClass}
            />
            <select
              name="roleId"
              required
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <button className={buttonClass}>Add staff member</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            If the email already has a Gatehouse account, the existing identity
            is reused — one global login works across tenants.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
