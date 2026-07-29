import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { Card, buttonClass, inputClass } from "@/components/ui";
import { AuditTable } from "@/components/audit-table";

const PAGE_SIZE = 50;

// Audit log with filters + pagination (Phase I). Strictly tenant-scoped:
// platform-level and other tenants' events are never visible here.
export default async function TenantAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    action?: string;
    entity?: string;
    actor?: string;
    page?: string;
  }>;
}) {
  const ctx = await requireTenantStaff("reports:view");
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const where = {
    tenantId: ctx.tenant.id,
    ...(params.action?.trim()
      ? { action: { contains: params.action.trim(), mode: "insensitive" as const } }
      : {}),
    ...(params.entity?.trim()
      ? { entityType: { contains: params.entity.trim(), mode: "insensitive" as const } }
      : {}),
    ...(params.actor?.trim()
      ? {
          actor: {
            OR: [
              { email: { contains: params.actor.trim(), mode: "insensitive" as const } },
              { name: { contains: params.actor.trim(), mode: "insensitive" as const } },
            ],
          },
        }
      : {}),
  };
  const [entries, total, entityTypes] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { actor: true },
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where: { tenantId: ctx.tenant.id },
      distinct: ["entityType"],
      select: { entityType: true },
      orderBy: { entityType: "asc" },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const keepParams = new URLSearchParams();
  if (params.action) keepParams.set("action", params.action);
  if (params.entity) keepParams.set("entity", params.entity);
  if (params.actor) keepParams.set("actor", params.actor);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Audit Log</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          {total.toLocaleString()} entr{total === 1 ? "y" : "ies"}
          {params.action || params.entity || params.actor ? " matching filters" : ""}.
        </p>
      </div>

      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Action contains
            <input
              name="action"
              defaultValue={params.action ?? ""}
              placeholder="e.g. price.changed"
              className={`${inputClass} mt-1 w-48`}
            />
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Entity type
            <select
              name="entity"
              defaultValue={params.entity ?? ""}
              className="mt-1 block w-48 rounded-md border border-brand-line px-2 py-2 text-[13px]"
            >
              <option value="">All</option>
              {entityTypes.map((entry) => (
                <option key={entry.entityType} value={entry.entityType}>
                  {entry.entityType}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            Actor (name or email)
            <input
              name="actor"
              defaultValue={params.actor ?? ""}
              className={`${inputClass} mt-1 w-48`}
            />
          </label>
          <button className={buttonClass}>Filter</button>
          {params.action || params.entity || params.actor ? (
            <Link
              href="/admin/audit"
              className="text-[12px] text-brand-muted underline hover:text-brand-ink"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </Card>

      <Card>
        <AuditTable entries={entries} />
        {pages > 1 ? (
          <div className="mt-4 flex items-center justify-between border-t border-brand-line pt-4 text-[12px]">
            <span className="text-brand-muted">
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 ? (
                <Link
                  href={`/admin/audit?${new URLSearchParams({ ...Object.fromEntries(keepParams), page: String(page - 1) })}`}
                  className="rounded-md border border-brand-line px-3 py-1 hover:bg-gray-50"
                >
                  ← Previous
                </Link>
              ) : null}
              {page < pages ? (
                <Link
                  href={`/admin/audit?${new URLSearchParams({ ...Object.fromEntries(keepParams), page: String(page + 1) })}`}
                  className="rounded-md border border-brand-line px-3 py-1 hover:bg-gray-50"
                >
                  Next →
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
