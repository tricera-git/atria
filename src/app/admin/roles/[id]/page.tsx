import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { PERMISSIONS } from "@/lib/permissions";
import { Card, ErrorNotice, buttonClass } from "@/components/ui";
import { updateRolePermissionsAction } from "../../actions";

export default async function RoleEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("staff:manage");
  const { id } = await params;
  const query = await searchParams;
  // Tenant-scoped lookup: a role id from another tenant 404s.
  const role = await prisma.staffRole.findFirst({
    where: { id, tenantId: ctx.tenant.id },
  });
  if (!role) notFound();

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Edit role: {role.name}</h1>
      <ErrorNotice message={query.error} />
      <Card>
        <form action={updateRolePermissionsAction} className="space-y-4">
          <input type="hidden" name="roleId" value={role.id} />
          <fieldset className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {Object.entries(PERMISSIONS).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="permissions"
                  value={key}
                  defaultChecked={role.permissions.includes(key)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <button className={buttonClass}>Save permissions</button>
        </form>
      </Card>
    </div>
  );
}
