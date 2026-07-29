import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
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
  completeCancellationAction,
  completeReturnAction,
  createShipmentAction,
  decideReturnAction,
  declineCancellationAction,
  manualRefundAction,
  markDeliveredAction,
} from "../actions";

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
      items: { include: { sku: true } },
      payments: { include: { paymentMethod: true } },
      statusHistory: { orderBy: { createdAt: "asc" } },
      shipments: {
        orderBy: { shippedAt: "asc" },
        include: {
          items: { include: { orderItem: true, lot: true } },
        },
      },
      cancellationRequests: { orderBy: { createdAt: "desc" } },
      returns: {
        orderBy: { createdAt: "desc" },
        include: { items: { include: { orderItem: true } } },
      },
      refunds: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!order) notFound();
  const canFulfill = ctx.can("fulfillment:manage");
  const canRefund = ctx.can("refunds:manage");

  // Remaining unshipped quantity per item + available lots per family
  const shippedByItem = new Map<string, number>();
  for (const shipment of order.shipments) {
    for (const item of shipment.items) {
      shippedByItem.set(
        item.orderItemId,
        (shippedByItem.get(item.orderItemId) ?? 0) + item.quantity,
      );
    }
  }
  const familyIds = [
    ...new Set(
      order.items
        .map((item) => item.sku?.familyId)
        .filter((familyId): familyId is string => Boolean(familyId)),
    ),
  ];
  const lots = familyIds.length
    ? await prisma.lot.findMany({
        where: {
          tenantId: ctx.tenant.id,
          familyId: { in: familyIds },
          status: "ACTIVE",
        },
        orderBy: { lotNumber: "asc" },
      })
    : [];
  const shippable =
    canFulfill && ["RECEIVED", "SHIPPED"].includes(order.status);
  const remainingItems = order.items.filter(
    (item) => item.quantity - (shippedByItem.get(item.id) ?? 0) > 0,
  );
  const openCancellation = order.cancellationRequests.find(
    (request) => request.status === "REQUESTED",
  );
  const shippingAddress = order.shippingAddress as {
    address1?: string;
    address2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
  } | null;
  const paidPayment = order.payments.find((p) =>
    ["CAPTURED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(p.status),
  );

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-bold tracking-tight">
            Order #{order.orderNumber}
          </h1>
          {paidPayment ? <StatusBadge status="paid" /> : null}
          <StatusBadge status={order.status.replace("_", " ")} />
        </div>
        <p className="mt-1 text-[13px] text-brand-muted">
          Placed on{" "}
          {order.placedAt.toLocaleString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}{" "}
          by {order.placedBy.name} from{" "}
          <Link
            href={`/admin/customers/${order.customerOrgId}`}
            className="font-semibold text-brand-ink hover:underline"
          >
            {order.organization.legalName}
          </Link>
          {order.poNumber ? ` · PO ${order.poNumber}` : ""}
        </p>
      </div>
      <ErrorNotice message={query.error} />

      {/* Customer info + logistics timeline (design screen 10) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Customer info">
          <Link
            href={`/admin/customers/${order.customerOrgId}`}
            className="flex items-center gap-3"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-bg text-[12px] font-bold text-brand-muted">
              {order.organization.legalName
                .split(/\s+/)
                .map((part) => part[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </span>
            <span>
              <span className="block text-[13px] font-semibold">
                {order.organization.legalName}
              </span>
              <span className="block text-[11px] text-brand-faint">
                {order.placedBy.email}
              </span>
            </span>
          </Link>
          {shippingAddress ? (
            <div className="mt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
                Shipping address
              </p>
              <p className="mt-1 text-[13px] text-brand-ink">
                {shippingAddress.address1}
                {shippingAddress.address2 ? (
                  <>
                    <br />
                    {shippingAddress.address2}
                  </>
                ) : null}
                <br />
                {shippingAddress.city}, {shippingAddress.state}{" "}
                {shippingAddress.postalCode}
              </p>
            </div>
          ) : null}
          {paidPayment ? (
            <div className="mt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-faint">
                Payment
              </p>
              <p className="mt-1 text-[13px]">
                {paidPayment.paymentMethod?.label ?? "—"}
                {paidPayment.gatewayTransactionId ? (
                  <code className="ml-2 rounded bg-brand-bg px-1.5 py-0.5 text-[11px]">
                    {paidPayment.gatewayTransactionId}
                  </code>
                ) : null}
              </p>
            </div>
          ) : null}
        </Card>

        <Card title="Logistics timeline">
          <div className="space-y-4">
            {order.statusHistory.map((entry, index) => (
              <div key={entry.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-brand-green bg-emerald-50 text-[10px] font-bold text-brand-green">
                    ✓
                  </span>
                  {index < order.statusHistory.length - 1 ? (
                    <span className="my-0.5 h-full w-px bg-brand-line" />
                  ) : null}
                </div>
                <div className="pb-1">
                  <p className="text-[13px] font-semibold capitalize">
                    {entry.status.toLowerCase().replace(/_/g, " ")}
                  </p>
                  <p className="text-[11px] text-brand-faint">
                    {entry.createdAt.toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>SKU</th>
              <th className={thClass}>Item</th>
              <th className={thClass}>Qty</th>
              <th className={thClass}>Shipped</th>
              <th className={thClass}>Unit</th>
              <th className={thClass}>Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td className={tdClass}>
                  <code className="text-xs">{item.skuCode}</code>
                </td>
                <td className={`${tdClass} font-medium`}>{item.name}</td>
                <td className={tdClass}>{item.quantity}</td>
                <td className={tdClass}>{shippedByItem.get(item.id) ?? 0}</td>
                <td className={tdClass}>${Number(item.unitPrice).toFixed(2)}</td>
                <td className={tdClass}>${Number(item.lineTotal).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 space-y-1 text-right text-sm">
          {Number(order.creditApplied) > 0 ? (
            <div className="text-emerald-700">
              Store credit applied: −${Number(order.creditApplied).toFixed(2)}
            </div>
          ) : null}
          <div className="text-lg font-semibold">
            Total: ${Number(order.total).toFixed(2)}
          </div>
        </div>
      </Card>

      <Card title="Shipments">
        {order.shipments.length ? (
          <div className="mb-4 space-y-3">
            {order.shipments.map((shipment, index) => (
              <div key={shipment.id} className="text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-medium">Shipment {index + 1}</span>
                  <StatusBadge status={shipment.status} />
                  <span className="text-slate-500">
                    {shipment.shippedAt.toISOString().slice(0, 10)}
                    {shipment.carrier ? ` · ${shipment.carrier}` : ""}
                    {shipment.trackingNumber
                      ? ` · ${shipment.trackingNumber}`
                      : ""}
                  </span>
                  {canFulfill && shipment.status === "SHIPPED" ? (
                    <form action={markDeliveredAction}>
                      <input type="hidden" name="orderId" value={order.id} />
                      <input
                        type="hidden"
                        name="shipmentId"
                        value={shipment.id}
                      />
                      <button className={secondaryButtonClass}>
                        Mark delivered
                      </button>
                    </form>
                  ) : null}
                </div>
                <ul className="mt-1 text-slate-600">
                  {shipment.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity} × {item.orderItem.name}
                      {item.lot ? ` · lot ${item.lot.lotNumber}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="mb-4 text-sm text-slate-500">No shipments yet.</p>
        )}

        {shippable && remainingItems.length ? (
          <form
            action={createShipmentAction}
            className="space-y-3 border-t border-slate-100 pt-4"
          >
            <input type="hidden" name="orderId" value={order.id} />
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              New shipment
            </div>
            {remainingItems.map((item) => {
              const remaining =
                item.quantity - (shippedByItem.get(item.id) ?? 0);
              const itemLots = lots.filter(
                (lot) =>
                  lot.familyId === item.sku?.familyId &&
                  (!lot.skuId || lot.skuId === item.skuId),
              );
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 text-sm"
                >
                  <input type="hidden" name="shipItemId" value={item.id} />
                  <label className="flex items-center gap-2">
                    Qty
                    <input
                      name="shipQty"
                      type="number"
                      min="0"
                      max={remaining}
                      defaultValue={remaining}
                      className={`${inputClass} w-20`}
                    />
                  </label>
                  <span>
                    of {remaining} × {item.name}
                  </span>
                  <label className="flex items-center gap-2">
                    Lot
                    <select
                      name="shipLotId"
                      className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                    >
                      <option value="">No lot</option>
                      {itemLots.map((lot) => (
                        <option key={lot.id} value={lot.id}>
                          {lot.lotNumber} ({lot.quantity} left)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-3">
              <label className="text-xs font-medium text-slate-600">
                Carrier
                <input name="carrier" className={`${inputClass} mt-1`} />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Tracking number
                <input name="trackingNumber" className={`${inputClass} mt-1`} />
              </label>
              <label className="flex-1 text-xs font-medium text-slate-600">
                Note
                <input name="note" className={`${inputClass} mt-1`} />
              </label>
            </div>
            <button className={buttonClass}>Create shipment</button>
          </form>
        ) : null}
      </Card>

      {order.cancellationRequests.length || order.status === "RECEIVED" ? (
        <Card title="Cancellation">
          {order.cancellationRequests.map((request) => (
            <div key={request.id} className="mb-3 text-sm">
              <StatusBadge status={request.status} />{" "}
              <span className="text-slate-600">
                requested {request.createdAt.toISOString().slice(0, 10)}
                {request.reason ? ` — "${request.reason}"` : ""}
                {request.note ? ` · note: ${request.note}` : ""}
              </span>
              {request.status === "REQUESTED" && canFulfill ? (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {canRefund ? (
                    <form
                      action={completeCancellationAction}
                      className="flex items-center gap-2"
                    >
                      <input type="hidden" name="orderId" value={order.id} />
                      <input
                        type="hidden"
                        name="requestId"
                        value={request.id}
                      />
                      <select
                        name="resolution"
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                      >
                        <option value="REFUND">Cancel & refund</option>
                        <option value="STORE_CREDIT">
                          Cancel & store credit
                        </option>
                      </select>
                      <button className={buttonClass}>Complete</button>
                    </form>
                  ) : null}
                  <form
                    action={declineCancellationAction}
                    className="flex items-center gap-2"
                  >
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="requestId" value={request.id} />
                    <input
                      name="note"
                      placeholder="Decline note"
                      className={`${inputClass} w-48`}
                    />
                    <button className={secondaryButtonClass}>Decline</button>
                  </form>
                </div>
              ) : null}
            </div>
          ))}
          {!openCancellation &&
          order.status === "RECEIVED" &&
          canRefund ? (
            <form
              action={completeCancellationAction}
              className="flex items-center gap-2"
            >
              <input type="hidden" name="orderId" value={order.id} />
              <select
                name="resolution"
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                <option value="REFUND">Cancel order & refund</option>
                <option value="STORE_CREDIT">
                  Cancel order & store credit
                </option>
              </select>
              <button className={secondaryButtonClass}>Cancel order</button>
            </form>
          ) : null}
        </Card>
      ) : null}

      {order.returns.length ? (
        <Card title="Returns / RMA">
          <div className="space-y-3 text-sm">
            {order.returns.map((returnRequest) => (
              <div key={returnRequest.id}>
                <div className="flex items-center gap-3">
                  <span className="font-medium">
                    {returnRequest.rmaNumber
                      ? `RMA-${returnRequest.rmaNumber}`
                      : "Return request"}
                  </span>
                  <StatusBadge status={returnRequest.status} />
                  <span className="text-slate-500">
                    {returnRequest.resolution === "REFUND"
                      ? "refund"
                      : "store credit"}
                    {returnRequest.reason ? ` — "${returnRequest.reason}"` : ""}
                  </span>
                </div>
                <ul className="mt-1 text-slate-600">
                  {returnRequest.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity} × {item.orderItem.name} ($
                      {Number(item.orderItem.unitPrice).toFixed(2)}/unit)
                    </li>
                  ))}
                </ul>
                {returnRequest.status === "REQUESTED" && canFulfill ? (
                  <div className="mt-2 flex flex-wrap gap-3">
                    <form action={decideReturnAction}>
                      <input type="hidden" name="orderId" value={order.id} />
                      <input
                        type="hidden"
                        name="returnId"
                        value={returnRequest.id}
                      />
                      <input type="hidden" name="approve" value="true" />
                      <button className={buttonClass}>
                        Approve & assign RMA
                      </button>
                    </form>
                    <form action={decideReturnAction} className="flex gap-2">
                      <input type="hidden" name="orderId" value={order.id} />
                      <input
                        type="hidden"
                        name="returnId"
                        value={returnRequest.id}
                      />
                      <input type="hidden" name="approve" value="false" />
                      <input
                        name="note"
                        placeholder="Decline note"
                        className={`${inputClass} w-48`}
                      />
                      <button className={secondaryButtonClass}>Decline</button>
                    </form>
                  </div>
                ) : null}
                {returnRequest.status === "APPROVED" && canRefund ? (
                  <form
                    action={completeReturnAction}
                    className="mt-2 flex items-center gap-3"
                  >
                    <input type="hidden" name="orderId" value={order.id} />
                    <input
                      type="hidden"
                      name="returnId"
                      value={returnRequest.id}
                    />
                    <label className="flex items-center gap-1 text-sm">
                      <input type="checkbox" name="restock" defaultChecked />
                      Restock items
                    </label>
                    <button className={buttonClass}>
                      Complete{" "}
                      {returnRequest.resolution === "REFUND"
                        ? "with refund"
                        : "with store credit"}
                    </button>
                  </form>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Payments & refunds">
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
            {order.refunds.map((refund) => (
              <li key={refund.id} className="text-slate-600">
                Refund ${Number(refund.amount).toFixed(2)}
                {refund.reason ? ` — ${refund.reason}` : ""}
                {refund.gatewayRefundId ? ` · ${refund.gatewayRefundId}` : ""}
              </li>
            ))}
          </ul>
          {canRefund &&
          order.payments.some((payment) =>
            ["CAPTURED", "PARTIALLY_REFUNDED"].includes(payment.status),
          ) ? (
            <form
              action={manualRefundAction}
              className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3"
            >
              <input type="hidden" name="orderId" value={order.id} />
              <input
                name="amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Amount $"
                className={`${inputClass} w-28`}
              />
              <input
                name="reason"
                placeholder="Reason"
                className={`${inputClass} flex-1`}
              />
              <button className={secondaryButtonClass}>Issue refund</button>
            </form>
          ) : null}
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
