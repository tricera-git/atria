import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import {
  Card,
  StatusBadge,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import type { OrderStatus } from "@/generated/prisma/client";

const FILTERS: { key: string; label: string; statuses: OrderStatus[] }[] = [
  { key: "open", label: "Open", statuses: ["RECEIVED", "SHIPPED"] },
  { key: "delivered", label: "Delivered", statuses: ["DELIVERED"] },
  {
    key: "problems",
    label: "Payment issues",
    statuses: ["PENDING_PAYMENT", "PAYMENT_FAILED"],
  },
  { key: "cancelled", label: "Cancelled", statuses: ["CANCELLED"] },
];

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const filter = FILTERS.find((f) => f.key === params.filter) ?? FILTERS[0];
  const orders = await prisma.order.findMany({
    where: { tenantId: ctx.tenant.id, status: { in: filter.statuses } },
    include: {
      organization: true,
      _count: { select: { items: true } },
    },
    orderBy: { placedAt: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <h1 className="text-xl font-semibold">Orders</h1>
        <nav className="flex gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={`/admin/orders?filter=${f.key}`}
              className={`rounded-full px-3 py-1 text-sm ${
                f.key === filter.key
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </Link>
          ))}
        </nav>
      </div>

      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Order</th>
              <th className={thClass}>Customer</th>
              <th className={thClass}>Placed</th>
              <th className={thClass}>Items</th>
              <th className={thClass}>Total</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id}>
                <td className={tdClass}>
                  <Link
                    href={`/admin/orders/${order.id}`}
                    className="font-medium underline"
                  >
                    #{order.orderNumber}
                  </Link>
                </td>
                <td className={tdClass}>{order.organization.legalName}</td>
                <td className={`${tdClass} text-slate-500`}>
                  {order.placedAt.toISOString().slice(0, 10)}
                </td>
                <td className={tdClass}>{order._count.items}</td>
                <td className={tdClass}>${Number(order.total).toFixed(2)}</td>
                <td className={tdClass}>
                  <StatusBadge status={order.status.replace("_", " ")} />
                </td>
              </tr>
            ))}
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No {filter.label.toLowerCase()} orders.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
