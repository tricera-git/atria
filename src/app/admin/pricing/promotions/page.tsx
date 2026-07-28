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
import { createPromotionAction, togglePromotionAction } from "../actions";

export default async function PromotionsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("pricing:control");
  const params = await searchParams;
  const [promotions, skus, families, tiers, organizations] = await Promise.all([
    prisma.promotion.findMany({
      where: { tenantId: ctx.tenant.id },
      include: {
        skus: { include: { sku: true } },
        families: { include: { family: true } },
      },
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
    prisma.tier.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { rank: "asc" },
    }),
    prisma.customerOrganization.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { legalName: "asc" },
    }),
  ]);

  const tierName = (id: string) => tiers.find((t) => t.id === id)?.name ?? "?";
  const orgName = (id: string) =>
    organizations.find((o) => o.id === id)?.legalName ?? "?";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-xl font-semibold">Pricing</h1>
        <PricingNav active="/admin/pricing/promotions" />
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Promotions">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Promotion</th>
              <th className={thClass}>Benefit</th>
              <th className={thClass}>Scope</th>
              <th className={thClass}>Eligibility</th>
              <th className={thClass}>Stacking</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {promotions.map((promotion) => (
              <tr
                key={promotion.id}
                className={promotion.isActive ? "" : "opacity-50"}
              >
                <td className={`${tdClass} font-medium`}>
                  {promotion.name}
                  {promotion.startsAt || promotion.endsAt ? (
                    <div className="text-xs font-normal text-slate-500">
                      {promotion.startsAt?.toISOString().slice(0, 10) ?? "…"} →{" "}
                      {promotion.endsAt?.toISOString().slice(0, 10) ?? "…"}
                    </div>
                  ) : null}
                </td>
                <td className={tdClass}>
                  {promotion.benefit === "FREE_SHIPPING"
                    ? "Free shipping"
                    : promotion.benefit === "PERCENT"
                      ? `${Number(promotion.value)}% off`
                      : `$${Number(promotion.value).toFixed(2)} off`}
                  {promotion.minSubtotal
                    ? ` (min $${Number(promotion.minSubtotal)})`
                    : ""}
                  {promotion.minQuantity
                    ? ` (min qty ${promotion.minQuantity})`
                    : ""}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {promotion.skus.length === 0 && promotion.families.length === 0
                    ? "All products"
                    : [
                        ...promotion.families.map((f) => f.family.name),
                        ...promotion.skus.map((s) => s.sku.name),
                      ].join(", ")}
                </td>
                <td className={`${tdClass} text-xs text-slate-500`}>
                  {promotion.eligibleTierIds.length
                    ? `Tiers: ${promotion.eligibleTierIds.map(tierName).join(", ")}`
                    : "All tiers"}
                  {promotion.excludedTierIds.length
                    ? ` · not ${promotion.excludedTierIds.map(tierName).join(", ")}`
                    : ""}
                  {promotion.excludedOrgIds.length
                    ? ` · excludes ${promotion.excludedOrgIds
                        .map(orgName)
                        .join(", ")}`
                    : ""}
                </td>
                <td className={tdClass}>
                  {promotion.stackable ? "Stackable" : "Not stackable"}
                </td>
                <td className={tdClass}>
                  <form action={togglePromotionAction}>
                    <input
                      type="hidden"
                      name="promotionId"
                      value={promotion.id}
                    />
                    <input
                      type="hidden"
                      name="isActive"
                      value={promotion.isActive ? "false" : "true"}
                    />
                    <button className={secondaryButtonClass}>
                      {promotion.isActive ? "Disable" : "Enable"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
            {promotions.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No promotions.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Create promotion">
        <form action={createPromotionAction} className="max-w-3xl space-y-3">
          <div className="flex flex-wrap gap-3">
            <input
              name="name"
              required
              placeholder="Promotion name"
              className={`${inputClass} flex-1`}
            />
            <select
              name="benefit"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="PERCENT">% off</option>
              <option value="FIXED">$ off / unit</option>
              <option value="FREE_SHIPPING">Free shipping</option>
            </select>
            <input
              name="value"
              type="number"
              step="0.01"
              min="0"
              placeholder="Value"
              className={`${inputClass} w-28`}
            />
            <input
              name="minQuantity"
              type="number"
              min="0"
              placeholder="Min qty"
              className={`${inputClass} w-28`}
            />
            <input
              name="minSubtotal"
              type="number"
              step="0.01"
              min="0"
              placeholder="Min subtotal $"
              className={`${inputClass} w-36`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <fieldset>
              <legend className="text-xs font-semibold uppercase text-slate-500">
                Eligible families (none = all products)
              </legend>
              <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                {families.map((family) => (
                  <label key={family.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="familyIds" value={family.id} />
                    {family.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-semibold uppercase text-slate-500">
                Eligible SKUs
              </legend>
              <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                {skus.map((sku) => (
                  <label key={sku.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="skuIds" value={sku.id} />
                    {sku.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <fieldset className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Eligible tiers:
              </span>
              {tiers.map((tier) => (
                <label key={tier.id} className="flex items-center gap-1">
                  <input type="checkbox" name="eligibleTierIds" value={tier.id} />
                  {tier.name}
                </label>
              ))}
            </fieldset>
            <fieldset className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Excluded tiers:
              </span>
              {tiers.map((tier) => (
                <label key={tier.id} className="flex items-center gap-1">
                  <input type="checkbox" name="excludedTierIds" value={tier.id} />
                  {tier.name}
                </label>
              ))}
            </fieldset>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-1">
              Only for:
              <select
                name="eligibleOrgIds"
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">All customers</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.legalName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              Exclude:
              <select
                name="excludedOrgIds"
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="">No exclusion</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.legalName}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500">
              Starts
              <input name="startsAt" type="date" className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs text-slate-500">
              Ends
              <input name="endsAt" type="date" className={`${inputClass} mt-1`} />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="stackable" defaultChecked /> Stackable
            </label>
          </div>
          <button className={buttonClass}>Create promotion</button>
        </form>
      </Card>
    </div>
  );
}
