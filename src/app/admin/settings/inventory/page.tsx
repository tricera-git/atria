import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { getInventorySyncConfig } from "@/server/inventory-sync";
import { Card, ErrorNotice, buttonClass, inputClass, secondaryButtonClass } from "@/components/ui";
import { runSyncNowAction, updateSyncConfigAction } from "./actions";

export default async function InventorySyncPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("settings:manage");
  const params = await searchParams;
  const [config, logs] = await Promise.all([
    getInventorySyncConfig(ctx.tenant.id),
    prisma.inventorySyncLog.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { startedAt: "desc" },
      take: 15,
    }),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Inventory sync</h1>
        <p className="mt-1 text-sm text-slate-600">
          With external inventory, local quantities are a cache: the worker
          pulls the feed on the configured interval, and external systems can
          push updates via <code>PATCH /api/v1/inventory/:sku</code>. The feed
          must return a JSON array of{" "}
          <code>{'{"sku": "BPC-157-10MG", "quantity": 40}'}</code>.
        </p>
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Configuration">
        <form action={updateSyncConfigAction} className="space-y-3">
          <label className="block text-xs font-medium text-slate-600">
            Inventory mode
            <select
              name="mode"
              defaultValue={config?.mode ?? "NATIVE"}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="NATIVE">Native — managed in Gatehouse</option>
              <option value="EXTERNAL">
                External — synced from a warehouse/inventory system
              </option>
            </select>
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block text-xs font-medium text-slate-600">
              Feed URL (JSON)
              <input
                name="feedUrl"
                defaultValue={config?.feedUrl ?? ""}
                placeholder="https://warehouse.example.com/inventory.json"
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Interval (minutes)
              <input
                name="intervalMinutes"
                type="number"
                min={5}
                defaultValue={config?.intervalMinutes ?? 30}
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <button className={buttonClass}>Save</button>
            {config?.mode === "EXTERNAL" && config.feedUrl ? null : (
              <span className="text-xs text-slate-500">
                Set mode to External with a feed URL to enable syncing.
              </span>
            )}
          </div>
        </form>
        {config?.mode === "EXTERNAL" && config.feedUrl ? (
          <form action={runSyncNowAction} className="mt-3">
            <button className={secondaryButtonClass}>Run sync now</button>
            <span className="ml-3 text-xs text-slate-500">
              Last run:{" "}
              {config.lastRunAt
                ? `${config.lastRunAt.toISOString().replace("T", " ").slice(0, 16)} (${config.lastStatus})`
                : "never"}
            </span>
          </form>
        ) : null}
      </Card>

      <Card title="Sync history">
        <ul className="space-y-1 text-xs">
          {logs.map((log) => {
            const mismatches = Array.isArray(log.mismatches)
              ? (log.mismatches as string[])
              : [];
            return (
              <li key={log.id} className="flex justify-between gap-4">
                <span className="min-w-0 truncate">
                  <span
                    className={
                      log.status === "SUCCESS"
                        ? "text-emerald-700"
                        : log.status === "ERROR"
                          ? "text-red-600"
                          : "text-amber-700"
                    }
                  >
                    {log.status}
                  </span>
                  {` · ${log.source} · ${log.itemsUpdated} updated`}
                  {mismatches.length > 0
                    ? ` · mismatches: ${mismatches.slice(0, 3).join("; ")}${mismatches.length > 3 ? "…" : ""}`
                    : ""}
                </span>
                <span className="shrink-0 text-slate-400">
                  {log.startedAt.toISOString().replace("T", " ").slice(0, 16)}
                </span>
              </li>
            );
          })}
          {logs.length === 0 ? (
            <li className="text-slate-500">No syncs yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
