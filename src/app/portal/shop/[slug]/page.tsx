import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/server/customer-context";
import {
  availabilityLabel,
  complementaryFamilies,
  visibleFamilyDetail,
} from "@/server/catalog-eligibility";
import { unitPricesForCustomer } from "@/server/pricing";
import {
  Card,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { setCartItemAction } from "../../commerce-actions";

export default async function FamilyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const ctx = await requireCustomer();
  const { slug } = await params;
  const detail = await visibleFamilyDetail(
    ctx.tenant.id,
    ctx.organization.id,
    slug,
  );
  if (!detail) notFound();
  const { family, skus } = detail;
  // Customer-specific pricing (§69): negotiated → tier → standard, plus any
  // auto-applied promotions at quantity 1.
  const prices = await unitPricesForCustomer(
    ctx.tenant.id,
    ctx.organization.id,
    skus.map((sku) => sku.id),
  );
  const canOrder = ctx.can("orders:place");
  const purchasable = (status: string) =>
    !["HIDDEN", "DISCONTINUED", "RESTRICTED", "COMING_SOON"].includes(status);
  const recommendations = await complementaryFamilies(
    ctx.tenant.id,
    ctx.organization.id,
    family.id,
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/portal/shop" className="text-sm text-slate-500 underline">
          ← Shop
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{family.name}</h1>
        {family.description ? (
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {family.description}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1">
          {family.tagAssignments.map((assignment) => (
            <span
              key={assignment.id}
              className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
            >
              {assignment.tag.name}
            </span>
          ))}
        </div>
        {family.ingredients.length ? (
          <p className="mt-2 text-xs text-slate-500">
            Ingredients:{" "}
            {family.ingredients
              .map((assignment) => assignment.ingredient.name)
              .join(", ")}
          </p>
        ) : null}
        {family.images.length ? (
          <div className="mt-3 flex flex-wrap gap-3">
            {family.images.map((image) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={image.id}
                src={image.url}
                alt={image.altText ?? family.name}
                className="h-32 w-40 rounded-lg border border-slate-200 object-cover"
              />
            ))}
          </div>
        ) : null}
      </div>

      <Card title="Options">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Variant</th>
              <th className={thClass}>Strength</th>
              <th className={thClass}>Vial size</th>
              <th className={thClass}>Price</th>
              <th className={thClass}>Availability</th>
              <th className={thClass}>Min qty</th>
              {canOrder ? <th className={thClass}></th> : null}
            </tr>
          </thead>
          <tbody>
            {skus.map((sku) => {
              const priced = prices.get(sku.id);
              const yourPrice = priced
                ? Number(priced.finalUnitPrice)
                : Number(sku.basePrice);
              const standard = Number(sku.basePrice);
              const noteParts = priced
                ? [
                    priced.baseSource === "NEGOTIATED"
                      ? "your negotiated price"
                      : priced.baseSource === "TIER"
                        ? "your tier price"
                        : null,
                    ...priced.promotions.map((promo) => promo.name),
                  ].filter(Boolean)
                : [];
              const discountNote = noteParts.length
                ? noteParts.join(" · ")
                : null;
              return (
                <tr key={sku.id}>
                  <td className={`${tdClass} font-medium`}>
                    {sku.variantLabel ?? sku.name}
                  </td>
                  <td className={tdClass}>{sku.strength ?? "—"}</td>
                  <td className={tdClass}>{sku.vialSize ?? "—"}</td>
                  <td className={tdClass}>
                    <span className="font-medium">${yourPrice.toFixed(2)}</span>
                    {yourPrice < standard ? (
                      <span className="ml-2 text-xs text-slate-400 line-through">
                        ${standard.toFixed(2)}
                      </span>
                    ) : null}
                    {discountNote ? (
                      <div className="text-xs text-emerald-700">
                        {discountNote}
                      </div>
                    ) : null}
                  </td>
                  <td className={tdClass}>
                    {availabilityLabel(
                      sku.status,
                      sku.quantityOnHand,
                      sku.trackInventory,
                    )}
                  </td>
                  <td className={tdClass}>
                    {sku.minQuantity > 1 ? sku.minQuantity : "—"}
                  </td>
                  {canOrder ? (
                    <td className={tdClass}>
                      {purchasable(sku.status) ? (
                        <form action={setCartItemAction} className="flex gap-1">
                          <input type="hidden" name="skuId" value={sku.id} />
                          <input
                            type="hidden"
                            name="returnTo"
                            value={`/portal/shop/${family.slug}`}
                          />
                          <input
                            name="quantity"
                            type="number"
                            min={sku.minQuantity}
                            defaultValue={sku.minQuantity}
                            className={`${inputClass} w-20`}
                          />
                          <button className={secondaryButtonClass}>Add</button>
                        </form>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              );
            })}
            {skus.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${tdClass} text-slate-500`}>
                  No options available to your account.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      {recommendations.length ? (
        <Card title="Pairs well with">
          <div className="flex flex-wrap gap-3">
            {recommendations.map((recommended) => (
              <Link
                key={recommended.id}
                href={`/portal/shop/${recommended.slug}`}
                className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium hover:border-slate-400"
              >
                {recommended.name}
                {recommended.description ? (
                  <span className="mt-0.5 block max-w-xs truncate text-xs font-normal text-slate-500">
                    {recommended.description}
                  </span>
                ) : null}
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      {family.documents.length ? (
        <Card title="Documents">
          <ul className="space-y-1 text-sm">
            {family.documents.map((document) => (
              <li key={document.id}>
                <a
                  href={document.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  {document.name}
                </a>
                {document.isCoa ? (
                  <span className="ml-2 text-xs text-slate-500">COA</span>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
