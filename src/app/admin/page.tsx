import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card, StatCard } from "@/components/ui";
import { AuditTable } from "@/components/audit-table";

export default async function AdminDashboard() {
  const ctx = await requireTenantStaff();
  const [staffCount, roleCount, recentAudit] = await Promise.all([
    prisma.tenantStaffMembership.count({ where: { tenantId: ctx.tenant.id } }),
    prisma.staffRole.count({ where: { tenantId: ctx.tenant.id } }),
    prisma.auditLog.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { actor: true },
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Staff members" value={staffCount} />
        <StatCard label="Roles" value={roleCount} />
        <StatCard label="Customers" value="Phase B" />
        <StatCard label="Orders" value="Phase E" />
      </div>
      <Card title="Recent activity">
        <AuditTable entries={recentAudit} />
      </Card>
    </div>
  );
}
