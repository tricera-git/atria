import Link from "next/link";
import { requireCustomer } from "@/server/customer-context";
import {
  visibleBundles,
  visibleFamilies,
} from "@/server/catalog-eligibility";
import { Card, secondaryButtonClass } from "@/components/ui";
import { SearchBox } from "./search-box";
import { setCartItemAction } from "../commerce-actions";

// Storefront catalog (design screen 3): image-forward family cards with
// variant counts and tags. Prices are shown on the family page where the
// customer-specific pricing pipeline runs.
export default async function ShopPage() {
  const ctx = await requireCustomer();
  const [families, bundles] = await Promise.all([
    visibleFamilies(ctx.tenant.id, ctx.organization.id),
    visibleBundles(ctx.tenant.id, ctx.organization.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Shop</h1>
        <p className="mt-1 text-[13px] text-brand-muted">
          Your catalog with {ctx.organization.legalName} pricing applied at
          checkout.
        </p>
      </div>
      <SearchBox />

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {families.map((family) => (
          <Link
            key={family.id}
            href={`/portal/shop/${family.slug}`}
            className="group overflow-hidden rounded-xl border border-brand-line bg-white transition-shadow hover:shadow-md"
          >
            <div className="flex h-40 items-center justify-center overflow-hidden bg-brand-bg">
              {family.images[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={family.images[0].url}
                  alt={family.name}
                  className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                />
              ) : (
                <span className="text-[40px] font-bold text-brand-line">
                  {family.name[0]}
                </span>
              )}
            </div>
            <div className="p-4">
              <div className="mb-1 flex items-start justify-between gap-2">
                <h2 className="text-[15px] font-semibold leading-snug">
                  {family.name}
                </h2>
                <span className="mt-0.5 shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                  {family._count.skus} option{family._count.skus === 1 ? "" : "s"}
                </span>
              </div>
              {family.description ? (
                <p className="line-clamp-2 text-[12px] text-brand-muted">
                  {family.description}
                </p>
              ) : null}
              {family.tagAssignments.length ? (
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {family.tagAssignments.map((assignment) => (
                    <span
                      key={assignment.id}
                      className="rounded-full bg-brand-bg px-2 py-0.5 text-[10px] text-brand-muted"
                    >
                      {assignment.tag.name}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </Link>
        ))}
        {families.length === 0 ? (
          <Card className="md:col-span-2 lg:col-span-3">
            <p className="text-[13px] text-brand-muted">
              No products are available to your account yet.
            </p>
          </Card>
        ) : null}
      </div>

      {bundles.length ? (
        <Card title="Bundles & kits">
          <ul className="space-y-3">
            {bundles.map((bundle) => (
              <li
                key={bundle.id}
                className="flex items-baseline justify-between gap-4 text-[13px]"
              >
                <div>
                  <span className="font-medium">{bundle.name}</span>
                  <span className="ml-2 text-[11px] text-brand-faint">
                    {bundle.components
                      .map(
                        (component) =>
                          `${component.quantity} × ${component.component.name}`,
                      )
                      .join(" · ")}
                  </span>
                </div>
                <span className="tnum flex items-center gap-3 font-semibold whitespace-nowrap">
                  ${Number(bundle.basePrice).toFixed(2)}
                  {ctx.can("orders:place") ? (
                    <form action={setCartItemAction}>
                      <input type="hidden" name="skuId" value={bundle.id} />
                      <input type="hidden" name="quantity" value="1" />
                      <input type="hidden" name="returnTo" value="/portal/shop" />
                      <button className={secondaryButtonClass}>
                        Add to cart
                      </button>
                    </form>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
