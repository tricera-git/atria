import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import { unitPricesForCustomer } from "@/server/pricing";
import {
  Card,
  ErrorNotice,
  buttonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { acceptQuoteAction } from "../../commerce-actions";

// Quote review (§30): the customer sees CURRENT prices for the prepared
// items, then loads them into their cart and checks out normally.
export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireCustomer();
  const { id } = await params;
  const query = await searchParams;
  const quote = await prisma.quote.findFirst({
    where: { id, tenantId: ctx.tenant.id, customerOrgId: ctx.organization.id },
    include: {
      createdBy: true,
      items: { include: { sku: true } },
    },
  });
  if (!quote) notFound();
  const prices = await unitPricesForCustomer(
    ctx.tenant.id,
    ctx.organization.id,
    quote.items.map((item) => item.skuId),
  );

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">
        Order prepared by {quote.createdBy.name}
      </h1>
      <ErrorNotice message={query.error} />
      {quote.message ? (
        <Card>
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {quote.message}
          </p>
        </Card>
      ) : null}

      <Card title="Items (current prices)">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Item</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Current unit price</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((item) => (
              <tr key={item.id}>
                <td className={`${tdClass} font-medium`}>{item.sku.name}</td>
                <td className={tdClass}>{item.quantity}</td>
                <td className={tdClass}>
                  $
                  {prices.get(item.skuId)?.finalUnitPrice ??
                    Number(item.sku.basePrice).toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {quote.status === "OPEN" ? (
          <form action={acceptQuoteAction} className="mt-4">
            <input type="hidden" name="quoteId" value={quote.id} />
            <button className={buttonClass}>
              Load into cart &amp; review checkout
            </button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            This quote has already been {quote.status.toLowerCase()}.
          </p>
        )}
        <p className="mt-2 text-xs text-slate-500">
          Prices shown are today&apos;s prices for your account — quotes never
          lock in historical pricing.
        </p>
      </Card>
    </div>
  );
}
