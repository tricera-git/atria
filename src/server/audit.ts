import { prisma } from "@/lib/prisma";
import type { AuditActorType, Prisma } from "@/generated/prisma/client";

export interface AuditEntry {
  tenantId?: string | null;
  actorUserId?: string | null;
  actorType?: AuditActorType;
  impersonatedUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValue?: Prisma.InputJsonValue;
  newValue?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
}

// Append-only audit trail. Accepts an optional transaction client so audit
// rows commit atomically with the mutation they describe.
export async function audit(
  entry: AuditEntry,
  tx: Pick<typeof prisma, "auditLog"> = prisma,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: entry.tenantId ?? null,
      actorUserId: entry.actorUserId ?? null,
      actorType: entry.actorType ?? "USER",
      impersonatedUserId: entry.impersonatedUserId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      oldValue: entry.oldValue,
      newValue: entry.newValue,
      metadata: entry.metadata,
    },
  });
}
