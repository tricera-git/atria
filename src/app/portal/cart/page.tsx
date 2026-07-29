import Link from "next/link";
import { requireCustomer } from "@/server/customer-context";
import { listSavedCarts, loadCartView } from "@/server/cart";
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
  loadSavedCartAction,
  saveCartAction,
  setCartItemAction,
} from "../commerce-actions";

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

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Cart</h1>
      <ErrorNotice message={params.error} />
      {params.warning ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {params.warning}
        </div>
      ) : null}
      {warnings.map((warning) => (
        <div
          key={warning}
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {warning}
        </div>
      ))}

      <Card>
        {cart.items.length === 0 ? (
          <p className="text-sm text-slate-500">
            Your cart is empty.{" "}
            <Link href="/portal/shop" className="underline">
              Browse the catalog
            </Link>
            .
          </p>
        ) : (
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Item</th>
                <th className={thClass}>Qty</th>
                <th className={thClass}>Unit price</th>
                <th className={thClass}>Discounts</th>
                <th className={thClass}>Line total</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody>
              {pricing?.lines.map((line) => (
                <tr key={line.skuId}>
                  <td className={`${tdClass} font-medium`}>{line.name}</td>
                  <td className={tdClass}>
                    {canOrder ? (
                      <form action={setCartItemAction} className="flex gap-1">
                        <input type="hidden" name="skuId" value={line.skuId} />
                        <input type="hidden" name="stay" value="1" />
                        <input
                          name="quantity"
                          type="number"
                          min="0"
                          defaultValue={line.quantity}
                          className={`${inputClass} w-20`}
                        />
                        <button className={secondaryButtonClass}>Set</button>
                      </form>
                    ) : (
                      line.quantity
                    )}
                  </td>
                  <td className={tdClass}>
                    ${line.finalUnitPrice}
                    {Number(line.finalUnitPrice) <
                    Number(line.standardPrice) ? (
                      <span className="ml-1 text-xs text-slate-400 line-through">
                        ${line.standardPrice}
                      </span>
                    ) : null}
                  </td>
                  <td className={`${tdClass} text-xs text-emerald-700`}>
                    {[
                      line.baseSource === "NEGOTIATED"
                        ? "negotiated price"
                        : line.baseSource === "TIER"
                          ? "tier price"
                          : null,
                      line.quantityRule?.name,
                      ...line.promotions.map((promo) => promo.name),
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </td>
                  <td className={`${tdClass} font-medium`}>${line.lineTotal}</td>
                  <td className={tdClass}>
                    {canOrder ? (
                      <form action={setCartItemAction}>
                        <input type="hidden" name="skuId" value={line.skuId} />
                        <input type="hidden" name="quantity" value="0" />
                        <input type="hidden" name="stay" value="1" />
                        <button className="text-xs text-slate-500 underline">
                          Remove
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {pricing ? (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
            <div className="text-sm text-slate-500">
              {pricing.freeShipping ? (
                <span className="text-emerald-700">
                  This order qualifies for free shipping.
                </span>
              ) : (
                "Prices are refreshed on every view and again at checkout."
              )}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-lg font-semibold">
                Subtotal: ${pricing.subtotal}
              </span>
              {canOrder ? (
                <Link href="/portal/checkout" className={buttonClass}>
                  Checkout
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </Card>

      {canOrder ? (
        <Card title="Saved carts">
          {savedCarts.length ? (
            <ul className="mb-4 space-y-2 text-sm">
              {savedCarts.map((saved) => (
                <li key={saved.id} className="flex items-center gap-3">
                  <span className="font-medium">{saved.name}</span>
                  <span className="text-xs text-slate-500">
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
            <p className="mb-4 text-sm text-slate-500">No saved carts.</p>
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
  );
}
