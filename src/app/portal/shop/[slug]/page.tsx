import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/server/customer-context";
import {
  availabilityLabel,
  complementaryFamilies,
  visibleFamilyDetail,
} from "@/server/catalog-eligibility";
import { unitPricesForCustomer } from "@/server/pricing";
import { inputClass, buttonClass } from "@/components/ui";
import { setCartItemAction } from "../../commerce-actions";

// Product family page (design screen 13): gallery on the left; badges, title,
// and a YOUR PRICE variant panel on the right; downloads and complementary
// "Complete the Regimen" cards below.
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
  const inStock = skus.some(
    (sku) => !sku.trackInventory || sku.quantityOnHand > 0,
  );

  return (
    <div className="space-y-10">
      {/* Breadcrumb */}
      <div className="text-[12px] text-brand-muted">
        <Link href="/portal/shop" className="hover:underline">
          Shop
        </Link>
        <span className="mx-1.5">›</span>
        <span className="font-semibold text-brand-ink">{family.name}</span>
      </div>

      <div className="grid gap-10 lg:grid-cols-2">
        {/* Gallery */}
        <div className="space-y-4">
          <div className="flex h-96 items-center justify-center overflow-hidden rounded-2xl border border-brand-line bg-white p-6">
            {family.images[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={family.images[0].url}
                alt={family.images[0].altText ?? family.name}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            ) : (
              <span className="text-[72px] font-bold text-brand-line">
                {family.name[0]}
              </span>
            )}
          </div>
          {family.images.length > 1 ? (
            <div className="flex flex-wrap gap-3">
              {family.images.slice(1).map((image) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={image.id}
                  src={image.url}
                  alt={image.altText ?? family.name}
                  className="h-20 w-20 rounded-xl border border-brand-line object-cover"
                />
              ))}
            </div>
          ) : null}
        </div>

        {/* Details */}
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {family.tagAssignments.slice(0, 1).map((assignment) => (
              <span
                key={assignment.id}
                className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-blue"
              >
                {assignment.tag.name}
              </span>
            ))}
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                inStock
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              }`}
            >
              {inStock ? "In stock" : "Limited availability"}
            </span>
          </div>
          <h1 className="text-[30px] font-bold leading-tight tracking-tight">
            {family.name}
          </h1>
          {family.description ? (
            <p className="mt-3 text-[14px] leading-relaxed text-brand-muted">
              {family.description}
            </p>
          ) : null}

          {/* Variant price panel */}
          <div className="mt-6 rounded-2xl border border-brand-line bg-white">
            <div className="border-b border-brand-line px-5 py-3 text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
              Your price{ctx.organization.legalName ? ` — ${ctx.organization.legalName}` : ""}
            </div>
            <div className="divide-y divide-brand-line">
              {skus.map((sku) => {
                const priced = prices.get(sku.id);
                const yourPrice = priced
                  ? Number(priced.finalUnitPrice)
                  : Number(sku.basePrice);
                const standard = Number(sku.basePrice);
                const noteParts = priced
                  ? [
                      priced.baseSource === "NEGOTIATED"
                        ? "Negotiated price"
                        : priced.baseSource === "TIER"
                          ? "Tier price"
                          : null,
                      ...priced.promotions.map((promo) => promo.name),
                    ].filter(Boolean)
                  : [];
                return (
                  <div
                    key={sku.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold">
                        {sku.variantLabel ?? sku.name}
                        {sku.vialSize ? (
                          <span className="ml-2 text-[11px] font-normal text-brand-faint">
                            {sku.vialSize}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-brand-faint">
                        {availabilityLabel(
                          sku.status,
                          sku.quantityOnHand,
                          sku.trackInventory,
                        )}
                        {sku.minQuantity > 1 ? ` · min ${sku.minQuantity}` : ""}
                      </p>
                      {noteParts.length ? (
                        <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-brand-green">
                          {noteParts.join(" · ")}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="tnum text-[20px] font-bold text-brand-blue">
                          ${yourPrice.toFixed(2)}
                        </p>
                        {yourPrice < standard ? (
                          <p className="tnum text-[11px] text-brand-faint line-through">
                            ${standard.toFixed(2)}
                          </p>
                        ) : null}
                      </div>
                      {canOrder && purchasable(sku.status) ? (
                        <form action={setCartItemAction} className="flex gap-1.5">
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
                            className={`${inputClass} w-16 text-center`}
                          />
                          <button className={buttonClass}>Add</button>
                        </form>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {skus.length === 0 ? (
                <p className="px-5 py-4 text-[13px] text-brand-muted">
                  No options available to your account.
                </p>
              ) : null}
            </div>
          </div>

          {/* Specifications */}
          {family.ingredients.length ? (
            <div className="mt-6">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Ingredients
              </p>
              <p className="text-[13px] text-brand-ink">
                {family.ingredients
                  .map((assignment) => assignment.ingredient.name)
                  .join(", ")}
              </p>
            </div>
          ) : null}

          {/* Downloads */}
          {family.documents.length ? (
            <div className="mt-6">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Downloads &amp; resources
              </p>
              <div className="space-y-2">
                {family.documents.map((document) => (
                  <a
                    key={document.id}
                    href={document.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-xl border border-brand-line bg-white px-4 py-3 text-[13px] font-medium transition-colors hover:border-brand-faint"
                  >
                    <span>
                      {document.name}
                      {document.isCoa ? (
                        <span className="ml-2 rounded bg-brand-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-brand-muted">
                          COA
                        </span>
                      ) : null}
                    </span>
                    <span className="text-brand-faint">↓</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Complementary products */}
      {recommendations.length ? (
        <section>
          <h2 className="mb-4 text-[20px] font-bold tracking-tight">
            Complete the regimen
          </h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {recommendations.map((recommended) => (
              <Link
                key={recommended.id}
                href={`/portal/shop/${recommended.slug}`}
                className="group overflow-hidden rounded-xl border border-brand-line bg-white transition-shadow hover:shadow-md"
              >
                <div className="flex h-32 items-center justify-center bg-brand-bg">
                  <span className="text-[32px] font-bold text-brand-line">
                    {recommended.name[0]}
                  </span>
                </div>
                <div className="p-4">
                  <p className="text-[14px] font-semibold">{recommended.name}</p>
                  {recommended.description ? (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-brand-muted">
                      {recommended.description}
                    </p>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
