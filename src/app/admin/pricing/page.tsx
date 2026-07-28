import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { applyDueScheduledPriceChanges } from "@/server/pricing-admin";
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
import { PricingNav } from "./pricing-nav";
import {
  createTierAction,
  saveTierPricesAction,
  setNegotiatedPriceAction,
} from "./actions";

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("pricing:control");
  const params = await searchParams;
  // Lazily apply any due scheduled changes when staff open pricing (worker in Phase H)
  await applyDueScheduledPriceChanges(ctx.tenant.id, null);

  const [tiers, skus, overrides, organizations] = await Promise.all([
    prisma.tier.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { rank: "asc" },
      include: { _count: { select: { organizations: true } } },
    }),
    prisma.productSKU.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { tierPrices: true },
      orderBy: { name: "asc" },
    }),
    prisma.customerPriceOverride.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { organization: true, sku: true },
      orderBy: { updatedAt: "desc" },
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
        <PricingNav active="/admin/pricing" />
      </div>
      <ErrorNotice message={params.error} />

      <Card title="Customer tiers">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Tier</th>
              <th className={thClass}>Rank</th>
              <th className={thClass}>Qualification</th>
              <th className={thClass}>Customers</th>
            </tr>
          </thead>
          <tbody>
            {tiers.map((tier) => (
              <tr key={tier.id}>
                <td className={`${tdClass} font-medium`}>{tier.name}</td>
                <td className={tdClass}>{tier.rank}</td>
                <td className={`${tdClass} text-slate-600`}>
                  {tier.minSpend
                    ? `${tier.spendBasis === "LIFETIME" ? "Lifetime" : `Trailing ${tier.trailingMonths}mo`} spend ≥ $${Number(tier.minSpend).toLocaleString()}`
                    : "Manual assignment only"}
                </td>
                <td className={tdClass}>{tier._count.organizations}</td>
              </tr>
            ))}
            {tiers.length === 0 ? (
              <tr>
                <td colSpan={4} className={`${tdClass} text-slate-500`}>
                  No tiers configured.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <form
          action={createTierAction}
          className="mt-4 flex max-w-3xl flex-wrap gap-3"
        >
          <input name="name" required placeholder="Tier name" className={inputClass} />
          <input
            name="rank"
            type="number"
            required
            placeholder="Rank (higher = better)"
            className={inputClass}
          />
          <input
            name="minSpend"
            type="number"
            step="0.01"
            placeholder="Min spend $ (optional)"
            className={inputClass}
          />
          <select
            name="spendBasis"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="LIFETIME">Lifetime spend</option>
            <option value="TRAILING_MONTHS">Trailing months</option>
          </select>
          <input
            name="trailingMonths"
            type="number"
            placeholder="Months (if trailing)"
            className={`${inputClass} w-36`}
          />
          <button className={buttonClass}>Add tier</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Spend-based automatic movement activates once orders exist (Phase E).
          Tier assignment per customer lives on the customer page.
        </p>
      </Card>

      <Card title="Tier prices (blank = tier uses standard price)">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>SKU</th>
              <th className={thClass}>Standard</th>
              {tiers.map((tier) => (
                <th key={tier.id} className={thClass}>
                  {tier.name}
                </th>
              ))}
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {skus.map((sku) => (
              <tr key={sku.id}>
                <td className={tdClass}>
                  <span className="font-medium">{sku.name}</span>
                </td>
                <td className={tdClass}>${Number(sku.basePrice).toFixed(2)}</td>
                {(() => {
                  const formId = `tier-prices-${sku.id}`;
                  return (
                    <>
                      {tiers.map((tier) => {
                        const tierPrice = sku.tierPrices.find(
                          (price) => price.tierId === tier.id,
                        );
                        return (
                          <td key={tier.id} className={tdClass}>
                            <input
                              form={formId}
                              type="hidden"
                              name="tierId"
                              value={tier.id}
                            />
                            <input
                              form={formId}
                              name="tierPrice"
                              type="number"
                              step="0.01"
                              min="0"
                              defaultValue={
                                tierPrice
                                  ? Number(tierPrice.price).toFixed(2)
                                  : ""
                              }
                              className={`${inputClass} w-24`}
                            />
                          </td>
                        );
                      })}
                      <td className={tdClass}>
                        <form action={saveTierPricesAction} id={formId}>
                          <input type="hidden" name="skuId" value={sku.id} />
                          <button className={secondaryButtonClass}>Save</button>
                        </form>
                      </td>
                    </>
                  );
                })()}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Negotiated customer prices">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Customer</th>
              <th className={thClass}>SKU</th>
              <th className={thClass}>Price</th>
              <th className={thClass}>Note</th>
            </tr>
          </thead>
          <tbody>
            {overrides.map((override) => (
              <tr key={override.id}>
                <td className={tdClass}>{override.organization.legalName}</td>
                <td className={tdClass}>{override.sku.name}</td>
                <td className={tdClass}>${Number(override.price).toFixed(2)}</td>
                <td className={`${tdClass} text-slate-500`}>
                  {override.note ?? "—"}
                </td>
              </tr>
            ))}
            {overrides.length === 0 ? (
              <tr>
                <td colSpan={4} className={`${tdClass} text-slate-500`}>
                  No negotiated prices.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <form
          action={setNegotiatedPriceAction}
          className="mt-4 flex max-w-3xl flex-wrap gap-3"
        >
          <select
            name="customerOrgId"
            required
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">Customer…</option>
            {organizations.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.legalName}
              </option>
            ))}
          </select>
          <select
            name="skuId"
            required
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">SKU…</option>
            {skus.map((sku) => (
              <option key={sku.id} value={sku.id}>
                {sku.name}
              </option>
            ))}
          </select>
          <input
            name="price"
            type="number"
            step="0.01"
            min="0"
            placeholder="Price (blank removes)"
            className={inputClass}
          />
          <input name="note" placeholder="Note (optional)" className={inputClass} />
          <button className={buttonClass}>Save negotiated price</button>
        </form>
      </Card>
    </div>
  );
}
