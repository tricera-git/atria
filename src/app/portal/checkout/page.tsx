import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { loadCartView } from "@/server/cart";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import { storeCreditBalance } from "@/server/store-credit";
import { getLoyaltyConfig, loyaltyBalance } from "@/server/loyalty";
import { ErrorNotice, buttonClass, inputClass } from "@/components/ui";
import { placeOrderAction } from "../commerce-actions";

// Checkout (design screen 19): address + payment radio cards on the left, a
// review-items summary with total-to-pay on the right. Cart is repriced and
// revalidated server-side at submission (§71).
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireCustomer("orders:place");
  const params = await searchParams;
  const [{ cart, pricing, warnings }, addresses, paymentMethods, settings, termsAccepted] =
    await Promise.all([
      loadCartView(ctx.tenant.id, ctx.organization.id, ctx.user.id),
      prisma.customerAddress.findMany({
        where: {
          tenantId: ctx.tenant.id,
          customerOrgId: ctx.organization.id,
          isActive: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.paymentMethod.findMany({
        where: {
          tenantId: ctx.tenant.id,
          customerOrgId: ctx.organization.id,
          status: "ACTIVE",
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      }),
      prisma.tenantCatalogSettings.findUnique({
        where: { tenantId: ctx.tenant.id },
      }),
      orgHasAcceptedActiveTerms(ctx.tenant.id, ctx.organization.id),
    ]);
  const [creditBalance, loyaltyConfig, pointsBalance] = await Promise.all([
    storeCreditBalance(ctx.tenant.id, ctx.organization.id),
    getLoyaltyConfig(ctx.tenant.id),
    loyaltyBalance(ctx.tenant.id, ctx.organization.id),
  ]);

  if (cart.items.length === 0 || !pricing) redirect("/portal/cart");
  const creditToApply = Math.min(
    Number(creditBalance),
    Number(pricing.subtotal),
  );
  const savings = pricing.lines.reduce(
    (sum, line) =>
      sum +
      (Number(line.standardPrice) - Number(line.finalUnitPrice)) * line.quantity,
    0,
  );
  const poMode = settings?.poNumberMode ?? "OPTIONAL";
  const defaultShipping =
    addresses.find((a) => a.isDefaultShipping) ?? addresses[0];
  const defaultBilling =
    addresses.find((a) => a.isDefaultBilling) ?? addresses[0];
  const defaultMethod = paymentMethods[0];
  const blocked =
    !termsAccepted || addresses.length === 0 || paymentMethods.length === 0;

  const radioCard =
    "block cursor-pointer rounded-xl border border-brand-line bg-white p-4 transition-colors peer-checked:border-brand-blue peer-checked:ring-1 peer-checked:ring-brand-blue/30 hover:border-brand-faint";

  return (
    <div className="space-y-6">
      <h1 className="text-[26px] font-bold tracking-tight">Checkout</h1>
      <ErrorNotice message={params.error} />
      {warnings.map((warning) => (
        <div
          key={warning}
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800"
        >
          {warning}
        </div>
      ))}

      {!termsAccepted ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          Terms must be accepted before your first order.{" "}
          <Link href="/portal/terms" className="underline">
            Review and accept
          </Link>
          .
        </div>
      ) : null}
      {addresses.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          Add an address first on the{" "}
          <Link href="/portal/organization" className="underline">
            Account page
          </Link>
          .
        </div>
      ) : null}
      {paymentMethods.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          Add a payment method first on the{" "}
          <Link href="/portal/organization" className="underline">
            Account page
          </Link>
          .
        </div>
      ) : null}

      {!blocked ? (
        <form action={placeOrderAction} className="grid gap-8 lg:grid-cols-5">
          <div className="space-y-8 lg:col-span-3">
            {/* Shipping address */}
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[17px] font-bold">Shipping Address</h2>
                <Link
                  href="/portal/organization"
                  className="text-[12px] font-medium text-brand-blue hover:underline"
                >
                  Manage addresses
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {addresses.map((address) => (
                  <label key={address.id}>
                    <input
                      type="radio"
                      name="shippingAddressId"
                      value={address.id}
                      defaultChecked={address.id === defaultShipping?.id}
                      className="peer sr-only"
                    />
                    <span className={radioCard}>
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-brand-blue">
                        {address.label}
                        {address.isDefaultShipping ? " · default" : ""}
                      </span>
                      <span className="block text-[13px] font-semibold">
                        {address.address1}
                      </span>
                      <span className="block text-[12px] text-brand-muted">
                        {address.address2 ? `${address.address2}, ` : ""}
                        {address.city}, {address.state} {address.postalCode}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            {/* Billing address */}
            <section>
              <h2 className="mb-3 text-[17px] font-bold">Billing Address</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {addresses.map((address) => (
                  <label key={address.id}>
                    <input
                      type="radio"
                      name="billingAddressId"
                      value={address.id}
                      defaultChecked={address.id === defaultBilling?.id}
                      className="peer sr-only"
                    />
                    <span className={radioCard}>
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-brand-blue">
                        {address.label}
                        {address.isDefaultBilling ? " · default" : ""}
                      </span>
                      <span className="block text-[13px] font-semibold">
                        {address.address1}
                      </span>
                      <span className="block text-[12px] text-brand-muted">
                        {address.address2 ? `${address.address2}, ` : ""}
                        {address.city}, {address.state} {address.postalCode}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            {/* Payment */}
            <section>
              <h2 className="mb-1 text-[17px] font-bold">Payment</h2>
              <p className="mb-3 text-[13px] text-brand-muted">
                Select your preferred payment method.
              </p>
              <div className="space-y-3">
                {paymentMethods.map((method) => (
                  <label key={method.id} className="block">
                    <input
                      type="radio"
                      name="paymentMethodId"
                      value={method.id}
                      defaultChecked={method.id === defaultMethod?.id}
                      className="peer sr-only"
                    />
                    <span className={`${radioCard} flex items-center justify-between`}>
                      <span>
                        <span className="block text-[13px] font-semibold">
                          {method.label}
                          {method.last4 ? ` ending in ${method.last4}` : ""}
                        </span>
                        <span className="block text-[11px] uppercase tracking-wider text-brand-faint">
                          {method.isDefault ? "Default" : method.type.toLowerCase()}
                        </span>
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              <div className="mt-4 space-y-4 rounded-xl bg-brand-bg/70 p-4">
                {poMode !== "HIDDEN" ? (
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                    Purchase order number
                    {poMode === "REQUIRED" ? " *" : " (optional)"}
                    <input
                      name="poNumber"
                      required={poMode === "REQUIRED"}
                      placeholder="e.g. PO-8812"
                      className={`${inputClass} mt-1.5`}
                    />
                  </label>
                ) : null}
                {loyaltyConfig.enabled && Number(pointsBalance) > 0 ? (
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
                    Redeem loyalty points — you have{" "}
                    {Number(pointsBalance).toFixed(0)} (worth $
                    {(Number(pointsBalance) * Number(loyaltyConfig.redemptionRate)).toFixed(2)}
                    )
                    <input
                      name="redeemPoints"
                      type="number"
                      min="0"
                      max={Number(pointsBalance)}
                      step="1"
                      defaultValue={0}
                      className={`${inputClass} mt-1.5`}
                    />
                    <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-brand-faint">
                      {(1 / Number(loyaltyConfig.redemptionRate)).toFixed(0)}{" "}
                      points = $1 off. Applied before store credit.
                    </span>
                  </label>
                ) : null}
              </div>
            </section>
          </div>

          {/* Review sidebar */}
          <div className="h-fit rounded-xl border border-brand-line bg-white p-6 lg:col-span-2 lg:sticky lg:top-6">
            <h2 className="mb-4 text-[16px] font-bold">Review Items</h2>
            <ul className="divide-y divide-brand-line">
              {pricing.lines.map((line) => (
                <li key={line.skuId} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold">{line.name}</p>
                    <p className="text-[11px] text-brand-faint">
                      Qty: {line.quantity} · ${line.finalUnitPrice} each
                    </p>
                  </div>
                  <span className="tnum shrink-0 text-[13px] font-semibold">
                    ${line.lineTotal}
                  </span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-2.5 border-t border-brand-line pt-4 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-brand-muted">Subtotal</dt>
                <dd className="tnum font-semibold">
                  ${(Number(pricing.subtotal) + savings).toFixed(2)}
                </dd>
              </div>
              {savings > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-brand-muted">Tier &amp; discount savings</dt>
                  <dd className="tnum font-semibold text-brand-green">
                    −${savings.toFixed(2)}
                  </dd>
                </div>
              ) : null}
              {creditToApply > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-brand-muted">Store credit applied</dt>
                  <dd className="tnum font-semibold text-brand-green">
                    −${creditToApply.toFixed(2)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-brand-muted">Shipping</dt>
                <dd className="tnum font-semibold">
                  {pricing.freeShipping ? "Free" : "Per shipping policy"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-brand-line pt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-muted">
                Total to pay
              </p>
              <p className="tnum text-[28px] font-bold text-brand-blue">
                ${(Number(pricing.subtotal) - creditToApply).toFixed(2)}
              </p>
            </div>
            <button className={`${buttonClass} mt-4 w-full py-3 text-[14px]`}>
              Confirm &amp; Place Order
            </button>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-brand-faint">
              By placing this order, you confirm that you are authorized to
              purchase on behalf of{" "}
              <strong>{ctx.organization.legalName}</strong>. Your cart is
              repriced and revalidated at submission; payment is charged
              immediately.
            </p>
          </div>
        </form>
      ) : null}
    </div>
  );
}
