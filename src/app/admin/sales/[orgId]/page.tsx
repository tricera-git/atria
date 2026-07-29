import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { customerHealth } from "@/server/customer-health";
import {
  Card,
  ErrorNotice,
  StatCard,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/ui";
import { createQuoteAction, placeRepOrderAction } from "../actions";

export default async function SalesAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ error?: string; sent?: string }>;
}) {
  const ctx = await requireTenantStaff("sales_orders:manage");
  const { orgId } = await params;
  const query = await searchParams;
  const org = await prisma.customerOrganization.findFirst({
    where: { id: orgId, tenantId: ctx.tenant.id },
    include: { tier: true },
  });
  if (!org) notFound();
  if (!ctx.can("customers:manage") && org.assignedSalesRepId !== ctx.user.id) {
    notFound(); // §32: reps only see assigned accounts
  }
  const [health, skus, recentOrders] = await Promise.all([
    customerHealth(ctx.tenant.id, org.id),
    prisma.productSKU.findMany({
      where: {
        tenantId: ctx.tenant.id,
        status: "ACTIVE",
        restrictions: { none: { customerOrgId: org.id } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.order.findMany({
      where: { tenantId: ctx.tenant.id, customerOrgId: org.id },
      orderBy: { placedAt: "desc" },
      take: 5,
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/sales" className="text-sm text-slate-500 underline">
          ← Sales
        </Link>
        <div className="mt-1 flex items-center gap-3">
          <h1 className="text-[22px] font-bold tracking-tight">{org.legalName}</h1>
          <StatusBadge status={org.status} />
          {org.tier ? (
            <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white">
              {org.tier.name}
            </span>
          ) : null}
          <span className="text-xs text-slate-500">
            Rep orders: {org.repOrderApproval === "AUTOMATIC" ? "automatic" : "manual customer approval"}
          </span>
        </div>
      </div>
      <ErrorNotice message={query.error} />
      {query.sent ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Quote sent — the customer has been emailed a review link.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Lifetime sales" value={`$${health.lifetimeSales}`} />
        <StatCard label="Avg order" value={`$${health.averageOrderValue}`} />
        <StatCard label="Trailing 90d" value={`$${health.trailing90}`} />
        <StatCard
          label="Last order"
          value={health.lastOrderAt?.toISOString().slice(0, 10) ?? "never"}
        />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Orders" value={health.orderCount} />
        <StatCard label="Store credit" value={`$${health.creditBalance}`} />
        <StatCard label="Loyalty pts" value={health.loyaltyBalance} />
        <StatCard
          label="Open cancellations"
          value={health.openCancellations}
        />
      </div>

      <Card title="Build an order for this customer">
        <form className="space-y-3">
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="flex gap-3">
              <select
                name="itemSkuId"
                defaultValue=""
                className="flex-1 rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="">
                  {index === 0 ? "Item…" : "Optional item…"}
                </option>
                {skus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.name} ({sku.skuCode})
                  </option>
                ))}
              </select>
              <input
                name="itemQty"
                type="number"
                min="0"
                defaultValue={0}
                className={`${inputClass} w-24`}
              />
            </div>
          ))}
          <input type="hidden" name="customerOrgId" value={org.id} />
          <label className="block text-xs font-medium text-slate-600">
            Message to customer (for quotes)
            <input
              name="message"
              placeholder="e.g. Restock for March — let me know if quantities look right"
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            PO number (for direct orders)
            <input name="poNumber" className={`${inputClass} mt-1 max-w-xs`} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button formAction={createQuoteAction} className={buttonClass}>
              Send as quote for customer checkout
            </button>
            {org.repOrderApproval === "AUTOMATIC" ? (
              <button
                formAction={placeRepOrderAction}
                className={secondaryButtonClass}
              >
                Place order now (charges default payment method)
              </button>
            ) : (
              <span className="self-center text-xs text-slate-500">
                Direct placement disabled — this customer requires manual
                approval, so send a quote instead.
              </span>
            )}
          </div>
        </form>
      </Card>

      <Card title="Recent orders">
        <ul className="space-y-1 text-sm">
          {recentOrders.map((order) => (
            <li key={order.id}>
              <Link href={`/admin/orders/${order.id}`} className="underline">
                #{order.orderNumber}
              </Link>{" "}
              · ${Number(order.total).toFixed(2)} ·{" "}
              {order.status.replace("_", " ").toLowerCase()} ·{" "}
              {order.placedAt.toISOString().slice(0, 10)}
              {order.repEntered ? (
                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                  rep-entered
                </span>
              ) : null}
            </li>
          ))}
          {recentOrders.length === 0 ? (
            <li className="text-slate-500">No orders yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
