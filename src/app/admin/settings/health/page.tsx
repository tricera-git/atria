import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { getInventorySyncConfig } from "@/server/inventory-sync";
import { Card } from "@/components/ui";

function ago(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function Light({ ok, warn }: { ok: boolean; warn?: boolean }) {
  return (
    <span
      className={`inline-block h-2.5 w-2.5 rounded-full ${
        ok ? "bg-brand-green" : warn ? "bg-brand-amber" : "bg-brand-red"
      }`}
    />
  );
}

// System health (Phase I): worker liveness, webhook delivery health,
// inventory sync, event/automation volume, and core counts.
export default async function SystemHealthPage() {
  const ctx = await requireTenantStaff("settings:manage");
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [
    heartbeat,
    failedDeliveries,
    pendingDeliveries,
    recentFailures,
    syncConfig,
    events24h,
    automations24h,
    counts,
  ] = await Promise.all([
    prisma.systemHeartbeat.findUnique({ where: { key: "worker" } }),
    prisma.webhookDelivery.count({
      where: { tenantId: ctx.tenant.id, status: "FAILED", createdAt: { gte: weekAgo } },
    }),
    prisma.webhookDelivery.count({
      where: { tenantId: ctx.tenant.id, status: "PENDING" },
    }),
    prisma.webhookDelivery.findMany({
      where: { tenantId: ctx.tenant.id, status: "FAILED" },
      include: { endpoint: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    getInventorySyncConfig(ctx.tenant.id),
    prisma.outboundEvent.count({
      where: { tenantId: ctx.tenant.id, occurredAt: { gte: dayAgo } },
    }),
    prisma.automationExecution.count({
      where: { tenantId: ctx.tenant.id, firedAt: { gte: dayAgo } },
    }),
    Promise.all([
      prisma.order.count({ where: { tenantId: ctx.tenant.id } }),
      prisma.customerOrganization.count({ where: { tenantId: ctx.tenant.id } }),
      prisma.productSKU.count({ where: { tenantId: ctx.tenant.id } }),
      prisma.auditLog.count({ where: { tenantId: ctx.tenant.id } }),
    ]),
  ]);

  const workerFresh = Boolean(
    heartbeat && heartbeat.at.getTime() > now.getTime() - 5 * 60_000,
  );
  const workerEver = Boolean(heartbeat);
  const [orderCount, customerCount, skuCount, auditCount] = counts;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">System health</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Operational signals for the worker, webhooks, and integrations.
        </p>
      </div>

      <Card>
        <ul className="divide-y divide-brand-line">
          <li className="flex items-center justify-between py-3">
            <span className="flex items-center gap-2.5 text-[13px] font-medium">
              <Light ok={workerFresh} warn={workerEver} />
              Background worker
            </span>
            <span className="text-[12px] text-brand-muted">
              {heartbeat
                ? `Last heartbeat ${ago(heartbeat.at)}`
                : "Never run — start with npm run worker"}
            </span>
          </li>
          <li className="flex items-center justify-between py-3">
            <span className="flex items-center gap-2.5 text-[13px] font-medium">
              <Light ok={failedDeliveries === 0} warn={failedDeliveries < 5} />
              Webhook deliveries
            </span>
            <span className="text-[12px] text-brand-muted">
              {failedDeliveries} exhausted failure
              {failedDeliveries === 1 ? "" : "s"} (7d) · {pendingDeliveries}{" "}
              pending ·{" "}
              <Link href="/admin/settings/webhooks" className="underline">
                manage
              </Link>
            </span>
          </li>
          <li className="flex items-center justify-between py-3">
            <span className="flex items-center gap-2.5 text-[13px] font-medium">
              <Light
                ok={syncConfig?.mode !== "EXTERNAL" || syncConfig?.lastStatus === "SUCCESS"}
                warn={syncConfig?.lastStatus === "PARTIAL"}
              />
              Inventory sync
            </span>
            <span className="text-[12px] text-brand-muted">
              {syncConfig?.mode === "EXTERNAL"
                ? `${syncConfig.lastStatus ?? "never run"}${syncConfig.lastRunAt ? ` · ${ago(syncConfig.lastRunAt)}` : ""}`
                : "Native inventory"}{" "}
              ·{" "}
              <Link href="/admin/settings/inventory" className="underline">
                configure
              </Link>
            </span>
          </li>
          <li className="flex items-center justify-between py-3">
            <span className="flex items-center gap-2.5 text-[13px] font-medium">
              <Light ok />
              Activity (24h)
            </span>
            <span className="text-[12px] text-brand-muted">
              {events24h} event{events24h === 1 ? "" : "s"} · {automations24h}{" "}
              automation run{automations24h === 1 ? "" : "s"}
            </span>
          </li>
        </ul>
      </Card>

      {recentFailures.length ? (
        <Card title="Recent webhook failures">
          <ul className="space-y-1.5 text-[12px]">
            {recentFailures.map((delivery) => (
              <li key={delivery.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{delivery.eventType}</span> →{" "}
                  {delivery.endpoint.url}
                  {delivery.responseCode ? ` (HTTP ${delivery.responseCode})` : ""}
                </span>
                <span className="shrink-0 text-brand-faint">
                  {ago(delivery.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title="Data volumes">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ["Orders", orderCount],
            ["Customers", customerCount],
            ["SKUs", skuCount],
            ["Audit entries", auditCount],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
                {label}
              </p>
              <p className="tnum mt-1 text-[20px] font-bold">
                {Number(value).toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
