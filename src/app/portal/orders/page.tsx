import Link from "next/link";
import { requireCustomer } from "@/server/customer-context";
import { listOrdersForOrg } from "@/server/orders";
import {
  Card,
  StatusBadge,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";

export default async function OrdersPage() {
  const ctx = await requireCustomer("orders:view");
  const orders = await listOrdersForOrg(ctx.tenant.id, ctx.organization.id);

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Orders</h1>
      <Card>
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Order</th>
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
                    href={`/portal/orders/${order.id}`}
                    className="font-medium underline"
                  >
                    #{order.orderNumber}
                  </Link>
                </td>
                <td className={`${tdClass} text-slate-500`}>
                  {order.placedAt.toISOString().slice(0, 10)}
                </td>
                <td className={tdClass}>{order._count.items}</td>
                <td className={tdClass}>${Number(order.total).toFixed(2)}</td>
                <td className={tdClass}>
                  <StatusBadge status={order.status} />
                </td>
              </tr>
            ))}
            {orders.length === 0 ? (
              <tr>
                <td colSpan={5} className={`${tdClass} text-slate-500`}>
                  No orders yet.{" "}
                  <Link href="/portal/shop" className="underline">
                    Start shopping
                  </Link>
                  .
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
