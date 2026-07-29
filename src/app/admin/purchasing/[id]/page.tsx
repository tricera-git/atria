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
import { receivePoAction, setPoStatusAction } from "../actions";

export default async function PurchaseOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireTenantStaff("catalog:manage");
  const { id } = await params;
  const query = await searchParams;
  const po = await prisma.purchaseOrder.findFirst({
    where: { id, tenantId: ctx.tenant.id },
    include: {
      vendor: true,
      items: { include: { sku: true } },
    },
  });
  if (!po) notFound();

  const receivable = ["SENT", "PARTIALLY_RECEIVED"].includes(po.status);
  const total = po.items.reduce(
    (sum, item) => sum + Number(item.unitCost) * item.quantityOrdered,
    0,
  );

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[22px] font-bold tracking-tight">
              PO-{po.poNumber}
            </h1>
            <StatusBadge status={po.status.replace(/_/g, " ")} />
          </div>
          <p className="mt-1 text-[13px] text-brand-muted">
            {po.vendor.name}
            {po.vendor.email ? ` · ${po.vendor.email}` : ""} · created{" "}
            {po.createdAt.toISOString().slice(0, 10)}
            {po.expectedAt
              ? ` · expected ${po.expectedAt.toISOString().slice(0, 10)}`
              : ""}
          </p>
          {po.notes ? (
            <p className="mt-1 text-[12px] text-brand-faint">{po.notes}</p>
          ) : null}
        </div>
        <div className="flex gap-2">
          {po.status === "DRAFT" ? (
            <form action={setPoStatusAction}>
              <input type="hidden" name="poId" value={po.id} />
              <input type="hidden" name="status" value="SENT" />
              <button className={buttonClass}>Mark sent</button>
            </form>
          ) : null}
          {["DRAFT", "SENT"].includes(po.status) ? (
            <form action={setPoStatusAction}>
              <input type="hidden" name="poId" value={po.id} />
              <input type="hidden" name="status" value="CANCELLED" />
              <button className={secondaryButtonClass}>Cancel PO</button>
            </form>
          ) : null}
          <Link href="/admin/purchasing" className={secondaryButtonClass}>
            Back
          </Link>
        </div>
      </div>
      <ErrorNotice message={query.error} />

      <form action={receivePoAction}>
        <input type="hidden" name="poId" value={po.id} />
        <Card>
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>SKU</th>
                <th className={thClass}>Item</th>
                <th className={`${thClass} text-right`}>Unit cost</th>
                <th className={`${thClass} text-right`}>Ordered</th>
                <th className={`${thClass} text-right`}>Received</th>
                {receivable ? (
                  <>
                    <th className={thClass}>Receive now</th>
                    <th className={thClass}>Lot # (optional)</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {po.items.map((item) => {
                const remaining = item.quantityOrdered - item.quantityReceived;
                return (
                  <tr key={item.id}>
                    <td className={`${tdClass} font-mono text-[12px]`}>
                      {item.sku.skuCode}
                    </td>
                    <td className={`${tdClass} font-medium`}>{item.sku.name}</td>
                    <td className={`${tdClass} tnum text-right`}>
                      ${Number(item.unitCost).toFixed(2)}
                    </td>
                    <td className={`${tdClass} tnum text-right`}>
                      {item.quantityOrdered}
                    </td>
                    <td className={`${tdClass} tnum text-right`}>
                      <span
                        className={
                          item.quantityReceived >= item.quantityOrdered
                            ? "font-medium text-brand-green"
                            : ""
                        }
                      >
                        {item.quantityReceived}
                      </span>
                    </td>
                    {receivable ? (
                      <>
                        <td className={tdClass}>
                          {remaining > 0 ? (
                            <input
                              name={`qty_${item.id}`}
                              type="number"
                              min="0"
                              max={remaining}
                              placeholder={`≤ ${remaining}`}
                              className={`${inputClass} w-24 text-center`}
                            />
                          ) : (
                            <span className="text-[11px] text-brand-green">
                              Complete
                            </span>
                          )}
                        </td>
                        <td className={tdClass}>
                          {remaining > 0 ? (
                            <input
                              name={`lot_${item.id}`}
                              placeholder="e.g. LOT-2407"
                              className={`${inputClass} w-32`}
                            />
                          ) : null}
                        </td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-4 flex items-center justify-between border-t border-brand-line pt-4">
            <p className="tnum text-[14px] font-bold">
              PO value: ${total.toFixed(2)}
            </p>
            {receivable ? (
              <button className={buttonClass}>Receive entered quantities</button>
            ) : null}
          </div>
        </Card>
      </form>
      <p className="text-[11px] text-brand-faint">
        Receiving increments on-hand inventory with a PURCHASE adjustment; a
        lot number creates or tops up the family lot so COAs can attach.
      </p>
    </div>
  );
}
