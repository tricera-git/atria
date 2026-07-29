import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/server/context";
import { StatCard } from "@/components/ui";

export default async function PlatformDashboard() {
  await requirePlatformAdmin();
  const [tenantCount, activeTenants, userCount, auditCount] =
    await Promise.all([
      prisma.tenant.count(),
      prisma.tenant.count({ where: { status: "ACTIVE" } }),
      prisma.user.count(),
      prisma.auditLog.count(),
    ]);

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Platform Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Tenants" value={tenantCount} />
        <StatCard label="Active tenants" value={activeTenants} />
        <StatCard label="Global users" value={userCount} />
        <StatCard label="Audit events" value={auditCount} />
      </div>
    </div>
  );
}
