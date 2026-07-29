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

const KANBAN_COLUMNS: {
  status: OrderStatus;
  label: string;
  accent: string;
}[] = [
  { status: "PENDING_PAYMENT", label: "Pending payment", accent: "border-t-amber-400" },
  { status: "PAYMENT_FAILED", label: "Payment failed", accent: "border-t-red-400" },
  { status: "RECEIVED", label: "Received", accent: "border-t-sky-400" },
  { status: "SHIPPED", label: "Shipped", accent: "border-t-violet-400" },
  { status: "DELIVERED", label: "Delivered", accent: "border-t-emerald-400" },
  { status: "CANCELLED", label: "Cancelled", accent: "border-t-slate-300" },
];

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; view?: string }>;
}) {
  const ctx = await requireTenantStaff();
  const params = await searchParams;
  const view = params.view === "kanban" ? "kanban" : "list";
  const filter = FILTERS.find((f) => f.key === params.filter) ?? FILTERS[0];
  const orders = await prisma.order.findMany({
    where: {
      tenantId: ctx.tenant.id,
      ...(view === "list" ? { status: { in: filter.statuses } } : {}),
    },
    include: {
      organization: true,
      _count: { select: { items: true } },
    },
    orderBy: { placedAt: "desc" },
    take: view === "kanban" ? 300 : 100,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-[22px] font-bold tracking-tight">Orders</h1>
        {view === "list" ? (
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
        ) : null}
        <div className="ml-auto flex overflow-hidden rounded-md border border-slate-300 text-sm">
          <Link
            href="/admin/orders"
            className={`px-3 py-1 ${
              view === "list"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            List
          </Link>
          <Link
            href="/admin/orders?view=kanban"
            className={`px-3 py-1 ${
              view === "kanban"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Kanban
          </Link>
        </div>
      </div>

      {view === "kanban" ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {KANBAN_COLUMNS.map((column) => {
            const columnOrders = orders.filter(
              (order) => order.status === column.status,
            );
            return (
              <div
                key={column.status}
                className={`w-64 shrink-0 rounded-lg border border-slate-200 border-t-4 bg-slate-50 ${column.accent}`}
              >
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {column.label}
                  </span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600">
                    {columnOrders.length}
                  </span>
                </div>
                <div className="space-y-2 px-2 pb-2">
                  {columnOrders.map((order) => (
                    <Link
                      key={order.id}
                      href={`/admin/orders/${order.id}`}
                      className="block rounded-md border border-slate-200 bg-white p-3 shadow-sm hover:border-slate-400"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">
                          #{order.orderNumber}
                        </span>
                        <span className="text-sm">
                          ${Number(order.total).toFixed(2)}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs text-slate-600">
                        {order.organization.legalName}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {order.placedAt.toISOString().slice(0, 10)} ·{" "}
                        {order._count.items} item
                        {order._count.items === 1 ? "" : "s"}
                      </div>
                    </Link>
                  ))}
                  {columnOrders.length === 0 ? (
                    <p className="px-1 pb-2 text-xs text-slate-400">
                      No orders.
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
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
      )}
    </div>
  );
}
