import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { setOrderStatusAction } from "../actions";

export default async function AdminOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const { id } = await params;
  const query = await searchParams;
  const order = await prisma.order.findFirst({
    where: { id, tenantId: ctx.tenant.id },
    include: {
      organization: true,
      placedBy: true,
      items: true,
      payments: { include: { paymentMethod: true } },
      statusHistory: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) notFound();
  const canFulfill = ctx.can("fulfillment:manage");
  const nextStatuses =
    order.status === "RECEIVED"
      ? (["SHIPPED", "CANCELLED"] as const)
      : order.status === "SHIPPED"
        ? (["DELIVERED"] as const)
        : ([] as const);

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Order #{order.orderNumber}</h1>
        <StatusBadge status={order.status.replace("_", " ")} />
        <Link
          href={`/admin/customers/${order.customerOrgId}`}
          className="text-sm underline"
        >
          {order.organization.legalName}
        </Link>
        <span className="text-sm text-slate-500">
          placed by {order.placedBy.name} ·{" "}
          {order.placedAt.toISOString().slice(0, 16).replace("T", " ")}
        </span>
        {canFulfill && nextStatuses.length ? (
          <div className="ml-auto flex gap-2">
            {nextStatuses.map((status) => (
              <form key={status} action={setOrderStatusAction}>
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="status" value={status} />
                <button className={secondaryButtonClass}>
                  Mark {status.toLowerCase()}
                </button>
              </form>
            ))}
          </div>
        ) : null}
      </div>
      <ErrorNotice message={query.error} />

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>SKU</th>
              <th className={thClass}>Item</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Unit</th>
              <th className={thClass}>Pricing snapshot</th>
              <th className={thClass}>Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => {
              const snapshot = item.priceSnapshot as {
                baseSource?: string;
                standardPrice?: string;
                tierPrice?: string | null;
                negotiatedPrice?: string | null;
                quantityRule?: { name: string; unitDiscount: string } | null;
                promotions?: { name: string; unitDiscount: string }[];
              } | null;
              return (
                <tr key={item.id}>
                  <td className={tdClass}>
                    <code className="text-xs">{item.skuCode}</code>
                  </td>
                  <td className={`${tdClass} font-medium`}>{item.name}</td>
                  <td className={tdClass}>{item.quantity}</td>
                  <td className={tdClass}>
                    ${Number(item.unitPrice).toFixed(2)}
                  </td>
                  <td className={`${tdClass} text-xs text-slate-500`}>
                    std ${snapshot?.standardPrice}
                    {snapshot?.tierPrice ? ` · tier $${snapshot.tierPrice}` : ""}
                    {snapshot?.negotiatedPrice
                      ? ` · negotiated $${snapshot.negotiatedPrice}`
                      : ""}
                    {snapshot?.quantityRule
                      ? ` · ${snapshot.quantityRule.name} −$${snapshot.quantityRule.unitDiscount}`
                      : ""}
                    {snapshot?.promotions?.map(
                      (promo) => ` · ${promo.name} −$${promo.unitDiscount}`,
                    )}
                  </td>
                  <td className={tdClass}>
                    ${Number(item.lineTotal).toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-3 text-right text-lg font-semibold">
          Total: ${Number(order.total).toFixed(2)}
          {order.freeShipping ? (
            <span className="ml-2 text-sm font-normal text-emerald-700">
              free shipping
            </span>
          ) : null}
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Payments">
          <ul className="space-y-2 text-sm">
            {order.payments.map((payment) => (
              <li key={payment.id}>
                <StatusBadge status={payment.status.replace("_", " ")} /> $
                {Number(payment.amount).toFixed(2)} via{" "}
                {payment.paymentMethod?.label ?? "—"}
                {payment.gatewayTransactionId
                  ? ` · txn ${payment.gatewayTransactionId}`
                  : ""}
                {payment.failureReason ? ` · ${payment.failureReason}` : ""}
              </li>
            ))}
          </ul>
          {order.poNumber ? (
            <p className="mt-3 text-sm text-slate-600">
              PO number: {order.poNumber}
            </p>
          ) : null}
        </Card>
        <Card title="History">
          <ul className="space-y-1 text-xs text-slate-500">
            {order.statusHistory.map((entry) => (
              <li key={entry.id}>
                {entry.createdAt.toISOString().slice(0, 16).replace("T", " ")} —{" "}
                {entry.status.replace("_", " ").toLowerCase()}
                {entry.note ? ` (${entry.note})` : ""}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
