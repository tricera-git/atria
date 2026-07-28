import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/server/customer-context";
import { getOrderForOrg } from "@/server/orders";
import {
  Card,
  StatusBadge,
  buttonClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { reorderAction } from "../../commerce-actions";

interface AddressJson {
  label?: string;
  contactName?: string | null;
  address1?: string;
  address2?: string | null;
  city?: string;
  state?: string;
  postalCode?: string;
}

function AddressBlock({ title, address }: { title: string; address: AddressJson }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </div>
      <div className="mt-1 text-sm text-slate-700">
        {address.contactName ? <div>{address.contactName}</div> : null}
        <div>{address.address1}</div>
        {address.address2 ? <div>{address.address2}</div> : null}
        <div>
          {[address.city, address.state, address.postalCode]
            .filter(Boolean)
            .join(", ")}
        </div>
      </div>
    </div>
  );
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ placed?: string }>;
}) {
  const ctx = await requireCustomer("orders:view");
  const { id } = await params;
  const query = await searchParams;
  const order = await getOrderForOrg(ctx.tenant.id, ctx.organization.id, id);
  if (!order) notFound();
  const canOrder = ctx.can("orders:place");
  const payment = order.payments.find((p) => p.status === "CAPTURED");

  return (
    <div className="max-w-3xl space-y-6">
      {query.placed ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          Order placed and paid — thank you!
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Order #{order.orderNumber}</h1>
        <StatusBadge status={order.status} />
        <span className="text-sm text-slate-500">
          {order.placedAt.toISOString().slice(0, 10)}
        </span>
        <div className="ml-auto flex gap-2">
          <a
            href={`/portal/orders/${order.id}/invoice`}
            className={secondaryButtonClass}
          >
            Download invoice
          </a>
          {canOrder ? (
            <form action={reorderAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button className={buttonClass}>Reorder</button>
            </form>
          ) : null}
        </div>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Item</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Unit</th>
              <th className={thClass}>Pricing</th>
              <th className={thClass}>Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => {
              const snapshot = item.priceSnapshot as {
                baseSource?: string;
                quantityRule?: { name: string } | null;
                promotions?: { name: string }[];
              } | null;
              const notes = [
                snapshot?.baseSource === "NEGOTIATED"
                  ? "negotiated price"
                  : snapshot?.baseSource === "TIER"
                    ? "tier price"
                    : null,
                snapshot?.quantityRule?.name,
                ...(snapshot?.promotions?.map((promo) => promo.name) ?? []),
              ].filter(Boolean);
              return (
                <tr key={item.id}>
                  <td className={`${tdClass} font-medium`}>{item.name}</td>
                  <td className={tdClass}>{item.quantity}</td>
                  <td className={tdClass}>
                    ${Number(item.unitPrice).toFixed(2)}
                  </td>
                  <td className={`${tdClass} text-xs text-slate-500`}>
                    {notes.join(" · ") || "standard"}
                  </td>
                  <td className={tdClass}>
                    ${Number(item.lineTotal).toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-3 space-y-1 text-right text-sm">
          <div>Subtotal: ${Number(order.subtotal).toFixed(2)}</div>
          <div>
            Shipping:{" "}
            {order.freeShipping
              ? "FREE"
              : `$${Number(order.shippingTotal).toFixed(2)}`}
          </div>
          <div className="text-lg font-semibold">
            Total: ${Number(order.total).toFixed(2)}
          </div>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <div className="space-y-4">
            <AddressBlock
              title="Ship to"
              address={order.shippingAddress as AddressJson}
            />
            <AddressBlock
              title="Bill to"
              address={order.billingAddress as AddressJson}
            />
            {order.poNumber ? (
              <div className="text-sm text-slate-600">
                PO number: {order.poNumber}
              </div>
            ) : null}
          </div>
        </Card>
        <Card title="Payment & history">
          {payment ? (
            <p className="text-sm text-slate-700">
              Paid with{" "}
              <span className="font-medium">
                {payment.paymentMethod?.label ?? "saved method"}
              </span>
              {payment.gatewayTransactionId ? (
                <span className="text-slate-500">
                  {" "}
                  · txn {payment.gatewayTransactionId}
                </span>
              ) : null}
            </p>
          ) : null}
          <ul className="mt-3 space-y-1 text-xs text-slate-500">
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

      <p className="text-xs text-slate-500">
        Need a change? Submitted orders can&apos;t be edited — place a new order
        for additional items, or contact{" "}
        {ctx.tenant.branding?.supportEmail ?? "support"} to request a
        cancellation.{" "}
        <Link href="/portal/orders" className="underline">
          Back to orders
        </Link>
      </p>
    </div>
  );
}
