import { prisma } from "@/lib/prisma";
import { requireTenantStaffAny } from "@/server/context";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { PricingNav } from "../pricing-nav";
import { applyDueChangesAction, schedulePriceChangeAction } from "../actions";

export default async function ScheduledChangesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaffAny("pricing:control", "sales_orders:manage");
  const params = await searchParams;
  const [changes, skus, tiers] = await Promise.all([
    prisma.scheduledPriceChange.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { sku: true },
      orderBy: [{ appliedAt: "asc" }, { effectiveAt: "asc" }],
      take: 100,
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { name: "asc" },
    }),
    prisma.tier.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { rank: "asc" },
    }),
  ]);

  const tierName = (id: string | null) =>
    id ? (tiers.find((t) => t.id === id)?.name ?? "?") : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-[22px] font-bold tracking-tight">Price Rules</h1>
        <PricingNav active="/admin/pricing/scheduled" />
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Scheduled & bulk price changes">
        <div className="mb-3">
          <form action={applyDueChangesAction}>
            <button className={secondaryButtonClass}>
              Apply due changes now
            </button>
          </form>
          <p className="mt-1 text-xs text-slate-500">
            Due changes also apply automatically when the pricing screens load;
            a background worker takes over in a later phase.
          </p>
        </div>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Target</th>
              <th className={thClass}>Change</th>
              <th className={thClass}>Effective</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Note</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((change) => (
              <tr key={change.id}>
                <td className={tdClass}>
                  {change.scope === "STANDARD_SKU"
                    ? (change.sku?.name ?? "(deleted SKU)")
                    : `All ${tierName(change.tierId)} tier prices`}
                </td>
                <td className={tdClass}>
                  {change.adjust === "SET"
                    ? `Set to $${Number(change.value).toFixed(2)}`
                    : `${Number(change.value) >= 0 ? "+" : ""}${Number(change.value)}%`}
                </td>
                <td className={tdClass}>
                  {change.effectiveAt.toISOString().slice(0, 16).replace("T", " ")}
                </td>
                <td className={tdClass}>
                  {change.appliedAt ? (
                    <span className="text-emerald-700">applied</span>
                  ) : (
                    <span className="text-amber-700">pending</span>
                  )}
                </td>
                <td className={`${tdClass} text-slate-500`}>
                  {change.note ?? "—"}
                </td>
              </tr>
            ))}
            {changes.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-slate-500`}>
                  No scheduled changes.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Schedule a change">
        <form
          action={schedulePriceChangeAction}
          className="flex max-w-3xl flex-wrap gap-3"
        >
          <select
            name="scope"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="STANDARD_SKU">Standard SKU price</option>
            <option value="TIER_BULK">Bulk: whole tier (%)</option>
          </select>
          <select
            name="skuId"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">SKU (for SKU scope)…</option>
            {skus.map((sku) => (
              <option key={sku.id} value={sku.id}>
                {sku.name}
              </option>
            ))}
          </select>
          <select
            name="tierId"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">Tier (for bulk scope)…</option>
            {tiers.map((tier) => (
              <option key={tier.id} value={tier.id}>
                {tier.name}
              </option>
            ))}
          </select>
          <select
            name="adjust"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="SET">Set to $</option>
            <option value="PERCENT">Adjust by %</option>
          </select>
          <input
            name="value"
            type="number"
            step="0.01"
            required
            placeholder="Value"
            className={`${inputClass} w-28`}
          />
          <input
            name="effectiveAt"
            type="datetime-local"
            required
            className={inputClass}
          />
          <input name="note" placeholder="Note (optional)" className={inputClass} />
          <button className={buttonClass}>Schedule</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Example: bulk scope + Gold + adjust by % + 3 + January 1 = &quot;Increase
          Gold tier pricing by 3% effective January 1.&quot;
        </p>
      </Card>
    </div>
  );
}
