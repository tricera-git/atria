import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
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
import { createQuantityRuleAction, toggleQuantityRuleAction } from "../actions";

export default async function QuantityRulesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("pricing:control");
  const params = await searchParams;
  const [rules, skus, families, tiers, organizations] = await Promise.all([
    prisma.quantityRule.findMany({
      where: { tenantId: ctx.tenant.id },
      include: {
        skus: { include: { sku: true } },
        families: { include: { family: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id, isBundle: false },
      orderBy: { name: "asc" },
    }),
    prisma.productFamily.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { name: "asc" },
    }),
    prisma.tier.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { rank: "asc" },
    }),
    prisma.customerOrganization.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { legalName: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-xl font-semibold">Pricing</h1>
        <PricingNav active="/admin/pricing/rules" />
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Quantity rules">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Rule</th>
              <th className={thClass}>Scope</th>
              <th className={thClass}>Threshold</th>
              <th className={thClass}>Discount</th>
              <th className={thClass}>Eligibility</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => (
              <tr key={rule.id} className={rule.isActive ? "" : "opacity-50"}>
                <td className={`${tdClass} font-medium`}>{rule.name}</td>
                <td className={`${tdClass} text-xs`}>
                  {rule.scope}
                  <div className="text-slate-500">
                    {rule.skus.map((s) => s.sku.name).join(", ")}
                    {rule.families.map((f) => f.family.name).join(", ")}
                  </div>
                </td>
                <td className={tdClass}>{rule.threshold}+</td>
                <td className={tdClass}>
                  {rule.discountType === "PERCENT"
                    ? `${Number(rule.discountValue)}% off`
                    : `$${Number(rule.discountValue).toFixed(2)} off`}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {rule.eligibleTierIds.length
                    ? `Tiers: ${rule.eligibleTierIds
                        .map((id) => tiers.find((t) => t.id === id)?.name ?? "?")
                        .join(", ")}`
                    : "All tiers"}
                  {rule.excludedOrgIds.length
                    ? ` · excludes ${rule.excludedOrgIds.length} customer(s)`
                    : ""}
                </td>
                <td className={tdClass}>
                  <form action={toggleQuantityRuleAction}>
                    <input type="hidden" name="ruleId" value={rule.id} />
                    <input
                      type="hidden"
                      name="isActive"
                      value={rule.isActive ? "false" : "true"}
                    />
                    <button className={secondaryButtonClass}>
                      {rule.isActive ? "Disable" : "Enable"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {rules.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No quantity rules.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Create quantity rule">
        <form action={createQuantityRuleAction} className="max-w-3xl space-y-3">
          <div className="flex flex-wrap gap-3">
            <input
              name="name"
              required
              placeholder="Rule name"
              className={`${inputClass} flex-1`}
            />
            <select
              name="scope"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="SAME_SKU">Same SKU only</option>
              <option value="SELECTED_SKUS">Selected SKUs combined</option>
              <option value="FAMILY">Within each family</option>
              <option value="SELECTED_FAMILIES">Selected families combined</option>
            </select>
            <input
              name="threshold"
              type="number"
              min="2"
              required
              placeholder="Qty threshold"
              className={`${inputClass} w-32`}
            />
            <select
              name="discountType"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="PERCENT">% off</option>
              <option value="FIXED">$ off / unit</option>
            </select>
            <input
              name="discountValue"
              type="number"
              step="0.01"
              min="0"
              required
              placeholder="Value"
              className={`${inputClass} w-28`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <fieldset>
              <legend className="text-xs font-semibold uppercase text-slate-500">
                SKUs (for SKU scopes)
              </legend>
              <div className="mt-1 max-h-32 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                {skus.map((sku) => (
                  <label key={sku.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="skuIds" value={sku.id} />
                    {sku.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-semibold uppercase text-slate-500">
                Families (for family scopes)
              </legend>
              <div className="mt-1 max-h-32 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                {families.map((family) => (
                  <label
                    key={family.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input type="checkbox" name="familyIds" value={family.id} />
                    {family.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <fieldset className="flex items-center gap-3">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Eligible tiers (none = all):
              </span>
              {tiers.map((tier) => (
                <label key={tier.id} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" name="eligibleTierIds" value={tier.id} />
                  {tier.name}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-1 text-sm">
              Exclude:
              <select
                name="excludedOrgIds"
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">No customer exclusion</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.legalName}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="text-xs text-slate-500">
              Starts
              <input name="startsAt" type="date" className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs text-slate-500">
              Ends
              <input name="endsAt" type="date" className={`${inputClass} mt-1`} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="stackable" defaultChecked /> Stackable
              with promotions
            </label>
          </div>
          <button className={buttonClass}>Create rule</button>
        </form>
      </Card>
    </div>
  );
}
