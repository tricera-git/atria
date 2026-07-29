import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { createRoleAction } from "../actions";

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const canManage = ctx.can("staff:manage");
  const roles = await prisma.staffRole.findMany({
    where: { tenantId: ctx.tenant.id },
    include: { _count: { select: { memberships: true } } },
    orderBy: { createdAt: "asc" },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Roles &amp; Permissions</h1>
      <ErrorNotice message={params.error} />
      {params.saved ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Role updated.
        </div>
      ) : null}

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Role</th>
              <th className={thClass}>Description</th>
              <th className={thClass}>Permissions</th>
              <th className={thClass}>Members</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role.id}>
                <td className={tdClass}>
                  {canManage ? (
                    <Link
                      href={`/admin/roles/${role.id}`}
                      className="font-medium underline"
                    >
                      {role.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{role.name}</span>
                  )}
                  {role.isSystem ? (
                    <span className="ml-2 text-xs text-slate-400">template</span>
                  ) : null}
                </td>
                <td className={`${tdClass} text-slate-600`}>
                  {role.description ?? "—"}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {role.permissions.length === Object.keys(PERMISSIONS).length
                    ? "All permissions"
                    : role.permissions
                        .map(
                          (key) => PERMISSIONS[key as PermissionKey] ?? key,
                        )
                        .join(", ")}
                </td>
                <td className={tdClass}>{role._count.memberships}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {canManage ? (
        <Card title="Create role">
          <form action={createRoleAction} className="max-w-2xl space-y-3">
            <input
              name="name"
              required
              placeholder="Role name"
              className={inputClass}
            />
            <fieldset className="grid grid-cols-2 gap-2 md:grid-cols-3">
              {Object.entries(PERMISSIONS).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="permissions" value={key} />
                  {label}
                </label>
              ))}
            </fieldset>
            <button className={buttonClass}>Create role</button>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
