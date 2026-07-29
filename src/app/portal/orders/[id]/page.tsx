import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomer } from "@/server/customer-context";
import { getOrderForOrg } from "@/server/orders";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import {
  reorderAction,
  requestCancellationAction,
  requestReturnAction,
} from "../../commerce-actions";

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
  searchParams: Promise<{ placed?: string; error?: string }>;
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
        <h1 className="text-[22px] font-bold tracking-tight">Order #{order.orderNumber}</h1>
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
          {Number(order.creditApplied) > 0 ? (
            <div className="text-emerald-700">
              Store credit applied: −${Number(order.creditApplied).toFixed(2)}
            </div>
          ) : null}
          {order.refunds.length ? (
            <div className="text-slate-500">
              Refunded: $
              {order.refunds
                .reduce((sum, refund) => sum + Number(refund.amount), 0)
                .toFixed(2)}
            </div>
          ) : null}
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

      <ErrorNotice message={query.error} />

      {order.shipments.length ? (
        <Card title="Shipments">
          <div className="space-y-4">
            {order.shipments.map((shipment, index) => (
              <div key={shipment.id} className="text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-medium">Shipment {index + 1}</span>
                  <StatusBadge status={shipment.status} />
                  <span className="text-slate-500">
                    {shipment.shippedAt.toISOString().slice(0, 10)}
                    {shipment.carrier ? ` · ${shipment.carrier}` : ""}
                    {shipment.trackingNumber
                      ? ` · tracking ${shipment.trackingNumber}`
                      : ""}
                  </span>
                </div>
                <ul className="mt-1 space-y-0.5 text-slate-600">
                  {shipment.items.map((item) => {
                    const coa = item.lot?.documents[0];
                    return (
                      <li key={item.id}>
                        {item.quantity} × {item.orderItem.name}
                        {item.lot ? (
                          <span className="text-xs text-slate-500">
                            {" "}
                            · lot {item.lot.lotNumber}
                            {coa ? (
                              <>
                                {" · "}
                                <a
                                  href={coa.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline"
                                >
                                  COA
                                </a>
                              </>
                            ) : (
                              " · COA for fulfilled lot: not available"
                            )}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {order.cancellationRequests.length ? (
        <Card title="Cancellation request">
          {order.cancellationRequests.map((request) => (
            <p key={request.id} className="text-sm text-slate-700">
              Status:{" "}
              <span className="font-medium">
                {request.status.toLowerCase()}
              </span>
              {request.note ? ` — ${request.note}` : ""}
            </p>
          ))}
        </Card>
      ) : canOrder && order.status === "RECEIVED" ? (
        <Card title="Request cancellation">
          <form
            action={requestCancellationAction}
            className="flex max-w-xl flex-wrap gap-3"
          >
            <input type="hidden" name="orderId" value={order.id} />
            <input
              name="reason"
              placeholder="Reason (optional)"
              className={`${inputClass} flex-1`}
            />
            <button className={secondaryButtonClass}>
              Request cancellation
            </button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            Paid orders are cancelled by our team after review — you&apos;ll get
            an email when it&apos;s processed.
          </p>
        </Card>
      ) : null}

      {order.returns.length ? (
        <Card title="Returns">
          <ul className="space-y-2 text-sm">
            {order.returns.map((returnRequest) => (
              <li key={returnRequest.id}>
                <span className="font-medium">
                  {returnRequest.rmaNumber
                    ? `RMA-${returnRequest.rmaNumber}`
                    : "Return request"}
                </span>{" "}
                <StatusBadge status={returnRequest.status} />{" "}
                <span className="text-slate-500">
                  {returnRequest.items
                    .map(
                      (item) => `${item.quantity} × ${item.orderItem.name}`,
                    )
                    .join(", ")}{" "}
                  → {returnRequest.resolution === "REFUND" ? "refund" : "store credit"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {canOrder &&
      ["SHIPPED", "DELIVERED"].includes(order.status) &&
      order.returns.every((r) => r.status === "DECLINED") ? (
        <Card title="Request a return">
          <form action={requestReturnAction} className="max-w-xl space-y-3">
            <input type="hidden" name="orderId" value={order.id} />
            {order.items.map((item) => (
              <label
                key={item.id}
                className="flex items-center gap-3 text-sm"
              >
                <input type="hidden" name="returnItemId" value={item.id} />
                <input
                  name="returnQty"
                  type="number"
                  min="0"
                  max={item.quantity}
                  defaultValue={0}
                  className={`${inputClass} w-20`}
                />
                of {item.quantity} × {item.name}
              </label>
            ))}
            <div className="flex flex-wrap gap-3">
              <select
                name="resolution"
                className="rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="REFUND">Refund to payment method</option>
                <option value="STORE_CREDIT">Store credit</option>
              </select>
              <input
                name="reason"
                placeholder="Reason"
                className={`${inputClass} flex-1`}
              />
              <button className={secondaryButtonClass}>Request return</button>
            </div>
          </form>
        </Card>
      ) : null}

      <p className="text-xs text-slate-500">
        Need a change? Submitted orders can&apos;t be edited — place a new order
        for additional items.{" "}
        <Link href="/portal/orders" className="underline">
          Back to orders
        </Link>
      </p>
    </div>
  );
}
