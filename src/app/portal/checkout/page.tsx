import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { loadCartView } from "@/server/cart";
import { orgHasAcceptedActiveTerms } from "@/server/terms";
import { storeCreditBalance } from "@/server/store-credit";
import { getLoyaltyConfig, loyaltyBalance } from "@/server/loyalty";
import {
  Card,
  ErrorNotice,
  buttonClass,
  inputClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { placeOrderAction } from "../commerce-actions";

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
  const poMode = settings?.poNumberMode ?? "OPTIONAL";
  const defaultShipping =
    addresses.find((a) => a.isDefaultShipping) ?? addresses[0];
  const defaultBilling =
    addresses.find((a) => a.isDefaultBilling) ?? addresses[0];
  const defaultMethod = paymentMethods[0];
  const blocked =
    !termsAccepted || addresses.length === 0 || paymentMethods.length === 0;

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Checkout</h1>
      <ErrorNotice message={params.error} />
      {warnings.map((warning) => (
        <div
          key={warning}
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {warning}
        </div>
      ))}

      <Card title="Order review (final prices)">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Item</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Unit</th>
              <th className={thClass}>Total</th>
            </tr>
          </thead>
          <tbody>
            {pricing.lines.map((line) => (
              <tr key={line.skuId}>
                <td className={tdClass}>{line.name}</td>
                <td className={tdClass}>{line.quantity}</td>
                <td className={tdClass}>${line.finalUnitPrice}</td>
                <td className={tdClass}>${line.lineTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 space-y-1 text-right">
          {creditToApply > 0 ? (
            <div className="text-sm text-emerald-700">
              Store credit auto-applied: −${creditToApply.toFixed(2)}
            </div>
          ) : null}
          <div className="text-lg font-semibold">
            {creditToApply > 0
              ? `To charge: $${(Number(pricing.subtotal) - creditToApply).toFixed(2)}`
              : `Total: $${pricing.subtotal}`}
            {pricing.freeShipping ? (
              <span className="ml-2 text-sm font-normal text-emerald-700">
                + free shipping
              </span>
            ) : null}
          </div>
        </div>
      </Card>

      {!termsAccepted ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Terms must be accepted before your first order.{" "}
          <Link href="/portal/terms" className="underline">
            Review and accept
          </Link>
          .
        </div>
      ) : null}
      {addresses.length === 0 ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Add an address first on the{" "}
          <Link href="/portal/organization" className="underline">
            Organization page
          </Link>
          .
        </div>
      ) : null}
      {paymentMethods.length === 0 ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Add a payment method first on the{" "}
          <Link href="/portal/organization" className="underline">
            Organization page
          </Link>
          .
        </div>
      ) : null}

      {!blocked ? (
        <Card title="Shipping, billing & payment">
          <form action={placeOrderAction} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm font-medium">
                Shipping address
                <select
                  name="shippingAddressId"
                  defaultValue={defaultShipping?.id}
                  className={`${inputClass} mt-1`}
                >
                  {addresses.map((address) => (
                    <option key={address.id} value={address.id}>
                      {address.label} — {address.address1}, {address.city}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Billing address
                <select
                  name="billingAddressId"
                  defaultValue={defaultBilling?.id}
                  className={`${inputClass} mt-1`}
                >
                  {addresses.map((address) => (
                    <option key={address.id} value={address.id}>
                      {address.label} — {address.address1}, {address.city}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block text-sm font-medium">
              Payment method
              <select
                name="paymentMethodId"
                defaultValue={defaultMethod?.id}
                className={`${inputClass} mt-1`}
              >
                {paymentMethods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.label}
                    {method.last4 ? ` •••• ${method.last4}` : ""}
                    {method.isDefault ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {loyaltyConfig.enabled && Number(pointsBalance) > 0 ? (
              <label className="block text-sm font-medium">
                Redeem loyalty points (you have{" "}
                {Number(pointsBalance).toFixed(0)} — worth $
                {(Number(pointsBalance) * Number(loyaltyConfig.redemptionRate)).toFixed(2)}
                )
                <input
                  name="redeemPoints"
                  type="number"
                  min="0"
                  max={Number(pointsBalance)}
                  step="1"
                  defaultValue={0}
                  className={`${inputClass} mt-1`}
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">
                  {(1 / Number(loyaltyConfig.redemptionRate)).toFixed(0)} points
                  = $1 off. Applied before store credit.
                </span>
              </label>
            ) : null}
            {poMode !== "HIDDEN" ? (
              <label className="block text-sm font-medium">
                PO number{poMode === "REQUIRED" ? " *" : " (optional)"}
                <input
                  name="poNumber"
                  required={poMode === "REQUIRED"}
                  className={`${inputClass} mt-1`}
                />
              </label>
            ) : null}
            <p className="text-xs text-slate-500">
              Your cart is repriced and revalidated at submission; payment is
              charged immediately.
            </p>
            <button className={`${buttonClass} w-full`}>
              Place order — ${pricing.subtotal}
            </button>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
