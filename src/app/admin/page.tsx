import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card, StatCard } from "@/components/ui";
import { AuditTable } from "@/components/audit-table";

export default async function AdminDashboard() {
  const ctx = await requireTenantStaff();
  const [staffCount, customerCount, orderCount, recentAudit] =
    await Promise.all([
      prisma.tenantStaffMembership.count({
        where: { tenantId: ctx.tenant.id },
      }),
      prisma.customerOrganization.count({
        where: { tenantId: ctx.tenant.id, status: "ACTIVE" },
      }),
      prisma.order.count({
        where: {
          tenantId: ctx.tenant.id,
          status: { in: ["RECEIVED", "SHIPPED", "DELIVERED"] },
        },
      }),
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
        <StatCard label="Active customers" value={customerCount} />
        <StatCard label="Paid orders" value={orderCount} />
        <StatCard label="Roles" value="—" />
      </div>
      <Card title="Recent activity">
        <AuditTable entries={recentAudit} />
      </Card>
    </div>
  );
}
