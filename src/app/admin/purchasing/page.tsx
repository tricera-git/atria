import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  StatusBadge,
  buttonClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

export default async function PurchasingPage() {
  const ctx = await requireTenantStaff("catalog:manage");
  const orders = await prisma.purchaseOrder.findMany({
    where: { tenantId: ctx.tenant.id },
    include: {
      vendor: true,
      items: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight">Purchasing</h1>
          <p className="mt-1 text-[13px] text-brand-muted">
            Purchase orders and inbound receiving. Receiving updates inventory
            and can create lots.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/purchasing/vendors" className={secondaryButtonClass}>
            Vendors
          </Link>
          <Link href="/admin/purchasing/new" className={buttonClass}>
            New Purchase Order
          </Link>
        </div>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>PO</th>
              <th className={thClass}>Vendor</th>
              <th className={thClass}>Lines</th>
              <th className={thClass}>Received</th>
              <th className={thClass}>Value</th>
              <th className={thClass}>Expected</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((po) => {
              const ordered = po.items.reduce(
                (sum, item) => sum + item.quantityOrdered,
                0,
              );
              const received = po.items.reduce(
                (sum, item) => sum + item.quantityReceived,
                0,
              );
              const value = po.items.reduce(
                (sum, item) =>
                  sum + Number(item.unitCost) * item.quantityOrdered,
                0,
              );
              return (
                <tr key={po.id}>
                  <td className={tdClass}>
                    <Link
                      href={`/admin/purchasing/${po.id}`}
                      className="font-medium hover:underline"
                    >
                      PO-{po.poNumber}
                    </Link>
                    <p className="text-[11px] text-brand-faint">
                      {po.createdAt.toISOString().slice(0, 10)}
                    </p>
                  </td>
                  <td className={tdClass}>{po.vendor.name}</td>
                  <td className={`${tdClass} tnum`}>{po.items.length}</td>
                  <td className={`${tdClass} tnum`}>
                    {received}/{ordered}
                  </td>
                  <td className={`${tdClass} tnum`}>
                    ${value.toFixed(2)}
                  </td>
                  <td className={`${tdClass} text-brand-muted`}>
                    {po.expectedAt?.toISOString().slice(0, 10) ?? "—"}
                  </td>
                  <td className={tdClass}>
                    <StatusBadge status={po.status.replace(/_/g, " ")} />
                  </td>
                </tr>
              );
            })}
            {orders.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${tdClass} text-brand-muted`}>
                  No purchase orders yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
