import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { listSavedCarts, loadCartView } from "@/server/cart";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/ui";
import {
  loadSavedCartAction,
  saveCartAction,
  setCartItemAction,
} from "../commerce-actions";

// Cart (design screen 15): line-item card with per-line discounts, plus an
// order-summary sidebar with savings and the checkout call to action.
export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; warning?: string }>;
}) {
  const ctx = await requireCustomer();
  const params = await searchParams;
  const [{ cart, pricing, warnings }, savedCarts] = await Promise.all([
    loadCartView(ctx.tenant.id, ctx.organization.id, ctx.user.id),
    listSavedCarts(ctx.tenant.id, ctx.organization.id, ctx.user.id),
  ]);
  const canOrder = ctx.can("orders:place");

  const skus = pricing
    ? await prisma.productSKU.findMany({
        where: { id: { in: pricing.lines.map((line) => line.skuId) } },
        include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } },
      })
    : [];
  const skuById = new Map(skus.map((sku) => [sku.id, sku]));

  const itemCount =
    pricing?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
  const savings =
    pricing?.lines.reduce(
      (sum, line) =>
        sum +
        (Number(line.standardPrice) - Number(line.finalUnitPrice)) *
          line.quantity,
      0,
    ) ?? 0;

  return (
    <div className="space-y-6">
      <h1 className="text-[26px] font-bold tracking-tight">Your Cart</h1>
      <ErrorNotice message={params.error} />
      {[params.warning, ...warnings].filter(Boolean).map((warning) => (
        <div
          key={warning}
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800"
        >
          {warning}
        </div>
      ))}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="overflow-hidden rounded-xl border border-brand-line bg-white">
            {cart.items.length === 0 ? (
              <p className="p-6 text-[13px] text-brand-muted">
                Your cart is empty.{" "}
                <Link href="/portal/shop" className="text-brand-blue underline">
                  Browse the catalog
                </Link>
                .
              </p>
            ) : (
              <>
                <div className="grid grid-cols-12 border-b border-brand-line bg-brand-bg/60 px-5 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
                  <span className="col-span-6">Product</span>
                  <span className="col-span-2">Quantity</span>
                  <span className="col-span-2 text-right">Price</span>
                  <span className="col-span-2 text-right">Total</span>
                </div>
                <div className="divide-y divide-brand-line">
                  {pricing?.lines.map((line) => {
                    const sku = skuById.get(line.skuId);
                    const discounts = [
                      line.baseSource === "NEGOTIATED"
                        ? "Negotiated price"
                        : line.baseSource === "TIER"
                          ? "Tier price"
                          : null,
                      line.quantityRule?.name,
                      ...line.promotions.map((promo) => promo.name),
                    ].filter(Boolean);
                    return (
                      <div
                        key={line.skuId}
                        className="grid grid-cols-12 items-center gap-y-3 px-5 py-4"
                      >
                        <div className="col-span-12 flex items-center gap-4 sm:col-span-6">
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-bg">
                            {sku?.images[0] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={sku.images[0].url}
                                alt={line.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="text-[20px] font-bold text-brand-line">
                                {line.name[0]}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-semibold">
                              {line.name}
                            </p>
                            <p className="text-[11px] text-brand-faint">
                              SKU: {sku?.skuCode ?? "—"}
                            </p>
                            {canOrder ? (
                              <form action={setCartItemAction}>
                                <input type="hidden" name="skuId" value={line.skuId} />
                                <input type="hidden" name="quantity" value="0" />
                                <input type="hidden" name="stay" value="1" />
                                <button className="mt-1 text-[12px] text-brand-muted underline hover:text-brand-ink">
                                  Remove
                                </button>
                              </form>
                            ) : null}
                          </div>
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          {canOrder ? (
                            <form action={setCartItemAction} className="flex gap-1">
                              <input type="hidden" name="skuId" value={line.skuId} />
                              <input type="hidden" name="stay" value="1" />
                              <input
                                name="quantity"
                                type="number"
                                min="0"
                                defaultValue={line.quantity}
                                className={`${inputClass} w-16 text-center`}
                              />
                              <button className={secondaryButtonClass}>Set</button>
                            </form>
                          ) : (
                            <span className="tnum text-[13px]">{line.quantity}</span>
                          )}
                          {discounts.length ? (
                            <p className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-brand-green">
                              {discounts.join(" · ")}
                            </p>
                          ) : null}
                        </div>
                        <div className="col-span-4 text-right sm:col-span-2">
                          <p className="tnum text-[14px] font-semibold">
                            ${line.finalUnitPrice}
                          </p>
                          {Number(line.finalUnitPrice) <
                          Number(line.standardPrice) ? (
                            <p className="tnum text-[11px] text-brand-faint line-through">
                              ${line.standardPrice}
                            </p>
                          ) : null}
                        </div>
                        <div className="col-span-4 text-right sm:col-span-2">
                          <p className="tnum text-[15px] font-bold text-brand-blue">
                            ${line.lineTotal}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between px-1">
            <Link
              href="/portal/shop"
              className="text-[13px] font-medium text-brand-muted hover:text-brand-ink"
            >
              ← Continue shopping
            </Link>
          </div>

          {canOrder ? (
            <Card title="Saved carts">
              {savedCarts.length ? (
                <ul className="mb-4 space-y-2 text-[13px]">
                  {savedCarts.map((saved) => (
                    <li key={saved.id} className="flex items-center gap-3">
                      <span className="font-medium">{saved.name}</span>
                      <span className="text-[11px] text-brand-faint">
                        {saved._count.items} item(s) ·{" "}
                        {saved.createdAt.toISOString().slice(0, 10)}
                      </span>
                      <form action={loadSavedCartAction}>
                        <input type="hidden" name="savedCartId" value={saved.id} />
                        <button className={secondaryButtonClass}>
                          Load into cart
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mb-4 text-[13px] text-brand-muted">
                  No saved carts.
                </p>
              )}
              {cart.items.length ? (
                <form action={saveCartAction} className="flex max-w-md gap-3">
                  <input
                    name="name"
                    required
                    placeholder="Save current cart as…"
                    className={inputClass}
                  />
                  <button className={secondaryButtonClass}>Save</button>
                </form>
              ) : null}
            </Card>
          ) : null}
        </div>

        {/* Order summary */}
        {pricing && cart.items.length > 0 ? (
          <div className="h-fit rounded-xl border border-brand-line bg-white p-6">
            <h2 className="mb-5 text-[16px] font-bold">Order Summary</h2>
            <dl className="space-y-3 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-brand-muted">
                  Subtotal ({itemCount} item{itemCount === 1 ? "" : "s"})
                </dt>
                <dd className="tnum font-semibold">
                  $
                  {(Number(pricing.subtotal) + savings).toFixed(2)}
                </dd>
              </div>
              {savings > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-brand-muted">Your pricing savings</dt>
                  <dd className="tnum font-semibold text-brand-green">
                    −${savings.toFixed(2)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-brand-muted">Shipping</dt>
                <dd className="tnum font-semibold">
                  {pricing.freeShipping ? "Free" : "Calculated at checkout"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex items-baseline justify-between border-t border-brand-line pt-4">
              <span className="text-[15px] font-bold">Estimated Total</span>
              <span className="tnum text-[22px] font-bold text-brand-blue">
                ${pricing.subtotal}
              </span>
            </div>
            {pricing.freeShipping ? (
              <div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2.5 text-[12px] text-emerald-800">
                This order qualifies for <strong>free shipping</strong>.
              </div>
            ) : null}
            {canOrder ? (
              <Link
                href="/portal/checkout"
                className={`${buttonClass} mt-5 w-full py-3`}
              >
                Proceed to Checkout →
              </Link>
            ) : null}
            <p className="mt-3 text-center text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
              Secure B2B transaction
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
