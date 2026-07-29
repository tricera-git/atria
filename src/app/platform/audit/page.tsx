import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/server/context";
import { Card } from "@/components/ui";
import { AuditTable } from "@/components/audit-table";

export default async function PlatformAuditPage() {
  await requirePlatformAdmin();
  const entries = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { actor: true },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Platform Audit Log</h1>
      <Card>
        <AuditTable entries={entries} />
      </Card>
    </div>
  );
}
