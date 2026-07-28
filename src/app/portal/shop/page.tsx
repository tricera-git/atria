import Link from "next/link";
import { requireCustomer } from "@/server/customer-context";
import {
  visibleBundles,
  visibleFamilies,
} from "@/server/catalog-eligibility";
import { Card, secondaryButtonClass } from "@/components/ui";
import { SearchBox } from "./search-box";
import { setCartItemAction } from "../commerce-actions";

export default async function ShopPage() {
  const ctx = await requireCustomer();
  const [families, bundles] = await Promise.all([
    visibleFamilies(ctx.tenant.id, ctx.organization.id),
    visibleBundles(ctx.tenant.id, ctx.organization.id),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Shop</h1>
      <SearchBox />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {families.map((family) => (
          <Link
            key={family.id}
            href={`/portal/shop/${family.slug}`}
            className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-400"
          >
            <div className="flex items-baseline justify-between">
              <h2 className="font-semibold">{family.name}</h2>
              <span className="text-xs text-slate-500">
                {family._count.skus} option
                {family._count.skus === 1 ? "" : "s"}
              </span>
            </div>
            {family.description ? (
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                {family.description}
              </p>
            ) : null}
            {family.tagAssignments.length ? (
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
            ) : null}
          </Link>
        ))}
        {families.length === 0 ? (
          <Card className="md:col-span-2 lg:col-span-3">
            <p className="text-sm text-slate-500">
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
                className="flex items-baseline justify-between gap-4 text-sm"
              >
                <div>
                  <span className="font-medium">{bundle.name}</span>
                  <span className="ml-2 text-xs text-slate-500">
                    {bundle.components
                      .map(
                        (component) =>
                          `${component.quantity} × ${component.component.name}`,
                      )
                      .join(" · ")}
                  </span>
                </div>
                <span className="flex items-center gap-3 whitespace-nowrap font-medium">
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
