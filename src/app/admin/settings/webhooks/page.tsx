import { prisma } from "@/lib/prisma";
import { requireTenantStaff } from "@/server/context";
import { EVENT_TYPES } from "@/server/events";
import { Card, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";
import { EndpointCreator, TestButton } from "./webhook-manager";
import { replayDeliveryAction, toggleEndpointAction } from "./actions";

export default async function WebhooksPage() {
  const ctx = await requireTenantStaff("webhooks:manage");
  const [endpoints, deliveries] = await Promise.all([
    prisma.webhookEndpoint.findMany({
      where: { tenantId: ctx.tenant.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.webhookDelivery.findMany({
      where: { tenantId: ctx.tenant.id },
      include: { endpoint: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight">Webhooks</h1>
        <p className="mt-1 text-sm text-slate-600">
          Events are delivered as signed JSON (HMAC-SHA256 over{" "}
          <code>timestamp.body</code> with the endpoint secret). Failed
          deliveries retry with exponential backoff, then can be replayed.
        </p>
      </div>

      <Card title="Add an endpoint">
        <EndpointCreator eventTypes={[...EVENT_TYPES]} />
      </Card>

      <Card title="Endpoints">
        <ul className="divide-y divide-slate-100">
          {endpoints.map((endpoint) => (
            <li
              key={endpoint.id}
              className="flex items-center justify-between gap-4 py-3"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-800">
                  {endpoint.url}
                  {!endpoint.isActive ? (
                    <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                      disabled
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {Array.isArray(endpoint.events)
                    ? (endpoint.events as string[]).join(", ")
                    : "*"}
                  {" · "}
                  {endpoint.lastSuccessAt
                    ? `last success ${endpoint.lastSuccessAt.toISOString().replace("T", " ").slice(0, 16)}`
                    : "no successful delivery yet"}
                  {endpoint.failureCount > 0
                    ? ` · ${endpoint.failureCount} exhausted failure${endpoint.failureCount === 1 ? "" : "s"}`
                    : ""}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <TestButton endpointId={endpoint.id} />
                <form action={toggleEndpointAction}>
                  <input type="hidden" name="endpointId" value={endpoint.id} />
                  <input
                    type="hidden"
                    name="isActive"
                    value={endpoint.isActive ? "false" : "true"}
                  />
                  <button className="text-xs text-slate-500 underline hover:text-slate-700">
                    {endpoint.isActive ? "Disable" : "Enable"}
                  </button>
                </form>
              </div>
            </li>
          ))}
          {endpoints.length === 0 ? (
            <li className="py-3 text-sm text-slate-500">No endpoints yet.</li>
          ) : null}
        </ul>
      </Card>

      <Card title="Recent deliveries">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Event</th>
              <th className={thClass}>Endpoint</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Attempts</th>
              <th className={thClass}>Response</th>
              <th className={thClass}></th>
            </tr>
          </thead>
          <tbody>
            {deliveries.map((delivery) => (
              <tr key={delivery.id}>
                <td className={`${tdClass} text-xs`}>
                  {delivery.eventType}
                  <div className="text-[10px] text-slate-400">
                    {delivery.createdAt.toISOString().replace("T", " ").slice(0, 16)}
                  </div>
                </td>
                <td className={`${tdClass} max-w-48 truncate text-xs text-slate-600`}>
                  {delivery.endpoint.url}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={delivery.status} />
                </td>
                <td className={`${tdClass} text-xs`}>{delivery.attempts}</td>
                <td className={`${tdClass} max-w-40 truncate text-xs text-slate-500`}>
                  {delivery.responseCode ?? "—"}
                  {delivery.responseExcerpt
                    ? ` · ${delivery.responseExcerpt.slice(0, 60)}`
                    : ""}
                </td>
                <td className={tdClass}>
                  {delivery.status === "FAILED" ? (
                    <form action={replayDeliveryAction}>
                      <input type="hidden" name="deliveryId" value={delivery.id} />
                      <button className="text-xs text-slate-500 underline hover:text-slate-700">
                        Replay
                      </button>
                    </form>
                  ) : null}
                </td>
              </tr>
            ))}
            {deliveries.length === 0 ? (
              <tr>
                <td colSpan={6} className={`${tdClass} text-slate-500`}>
                  No deliveries yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
