import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card } from "@/components/ui";
import { AuditTable } from "@/components/audit-table";

export default async function TenantAuditPage() {
  const ctx = await requireTenantStaff();
  // Strictly tenant-scoped: platform-level and other tenants' events are
  // never visible here.
  const entries = await prisma.auditLog.findMany({
    where: { tenantId: ctx.tenant.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { actor: true },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Audit Log</h1>
      <Card>
        <AuditTable entries={entries} />
      </Card>
    </div>
  );
}
