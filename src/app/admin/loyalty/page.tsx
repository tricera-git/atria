import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { getLoyaltyConfig } from "@/server/loyalty";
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
import {
  createAcceleratorAction,
  runLoyaltyExpiryAction,
  toggleAcceleratorAction,
  updateLoyaltyConfigAction,
} from "./actions";

export default async function LoyaltyAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("loyalty:manage");
  const params = await searchParams;
  const [config, accelerators, skus, families, recentLedger] =
    await Promise.all([
      getLoyaltyConfig(ctx.tenant.id),
      prisma.loyaltyAccelerator.findMany({
        where: { tenantId: ctx.tenant.id },
        include: { sku: true, family: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.productSKU.findMany({
        where: { tenantId: ctx.tenant.id },
        orderBy: { name: "asc" },
      }),
      prisma.productFamily.findMany({
        where: { tenantId: ctx.tenant.id },
        orderBy: { name: "asc" },
      }),
      prisma.loyaltyLedger.findMany({
        where: { tenantId: ctx.tenant.id },
        include: { organization: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Loyalty</h1>
      <ErrorNotice message={params.error} />

      <Card title="Program configuration">
        <form
          action={updateLoyaltyConfigAction}
          className="flex max-w-2xl flex-wrap items-end gap-4"
        >
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={config.enabled}
            />
            Program enabled
          </label>
          <label className="text-xs font-medium text-slate-600">
            Points per $1 spent
            <input
              name="pointsPerDollar"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(config.pointsPerDollar)}
              className={`${inputClass} mt-1 w-32`}
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            $ value per point at redemption
            <input
              name="redemptionRate"
              type="number"
              step="0.0001"
              min="0"
              defaultValue={Number(config.redemptionRate)}
              className={`${inputClass} mt-1 w-32`}
            />
          </label>
          <button className={buttonClass}>Save</button>
        </form>
        <div className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-3">
          <form action={runLoyaltyExpiryAction}>
            <button className={secondaryButtonClass}>
              Run 12-month expiry now
            </button>
          </form>
          <p className="text-xs text-slate-500">
            Points expire 12 months after each earning event; expiry runs from
            here until the background worker arrives. Staff cannot manually
            add or subtract points.
          </p>
        </div>
      </Card>

      <Card title="Accelerators">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Multiplier</th>
              <th className={thClass}>Target</th>
              <th className={thClass}>Window</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {accelerators.map((accelerator) => (
              <tr
                key={accelerator.id}
                className={accelerator.isActive ? "" : "opacity-50"}
              >
                <td className={`${tdClass} font-medium`}>{accelerator.name}</td>
                <td className={tdClass}>{Number(accelerator.multiplier)}×</td>
                <td className={tdClass}>
                  {accelerator.sku?.name ??
                    (accelerator.family
                      ? `${accelerator.family.name} family`
                      : "—")}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {accelerator.startsAt || accelerator.endsAt
                    ? `${accelerator.startsAt?.toISOString().slice(0, 10) ?? "…"} → ${accelerator.endsAt?.toISOString().slice(0, 10) ?? "…"}`
                    : "Ongoing"}
                </td>
                <td className={tdClass}>
                  <form action={toggleAcceleratorAction}>
                    <input
                      type="hidden"
                      name="acceleratorId"
                      value={accelerator.id}
                    />
                    <input
                      type="hidden"
                      name="isActive"
                      value={accelerator.isActive ? "false" : "true"}
                    />
                    <button className={secondaryButtonClass}>
                      {accelerator.isActive ? "Disable" : "Enable"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {accelerators.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-slate-500`}>
                  No accelerators.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <form
          action={createAcceleratorAction}
          className="mt-4 flex max-w-3xl flex-wrap gap-3"
        >
          <input
            name="name"
            required
            placeholder="Name (e.g. 2x points on BPC-157)"
            className={`${inputClass} flex-1`}
          />
          <input
            name="multiplier"
            type="number"
            step="0.1"
            min="1.1"
            required
            placeholder="Multiplier"
            className={`${inputClass} w-28`}
          />
          <select
            name="familyId"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">Family…</option>
            {families.map((family) => (
              <option key={family.id} value={family.id}>
                {family.name}
              </option>
            ))}
          </select>
          <select
            name="skuId"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">or SKU…</option>
            {skus.map((sku) => (
              <option key={sku.id} value={sku.id}>
                {sku.name}
              </option>
            ))}
          </select>
          <label className="text-xs text-slate-500">
            Starts
            <input name="startsAt" type="date" className={`${inputClass} mt-1`} />
          </label>
          <label className="text-xs text-slate-500">
            Ends
            <input name="endsAt" type="date" className={`${inputClass} mt-1`} />
          </label>
          <button className={`${buttonClass} self-end`}>Add accelerator</button>
        </form>
      </Card>

      <Card title="Recent ledger activity">
        <ul className="space-y-1 text-xs text-slate-600">
          {recentLedger.map((entry) => (
            <li key={entry.id}>
              {entry.createdAt.toISOString().slice(0, 10)} ·{" "}
              {entry.organization.legalName} ·{" "}
              <span
                className={
                  Number(entry.points) >= 0
                    ? "text-emerald-700"
                    : "text-slate-800"
                }
              >
                {Number(entry.points) >= 0 ? "+" : ""}
                {Number(entry.points).toFixed(0)} pts
              </span>{" "}
              · {entry.type.toLowerCase()}
              {entry.note ? ` — ${entry.note}` : ""}
            </li>
          ))}
          {recentLedger.length === 0 ? (
            <li className="text-slate-500">No loyalty activity yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
