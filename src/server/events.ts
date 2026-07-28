import { prisma } from "@/lib/prisma";
import {
  enqueueWebhookDeliveries,
  PAYLOAD_SCHEMA_VERSION,
} from "@/server/webhooks";
import type { Prisma } from "@/generated/prisma/client";

// Outbound event bus (codex §40, §53). Business services emit events after
// their transactions commit; each event is persisted (stable ID for consumer
// deduplication), fanned out to subscribed webhook endpoints, and evaluated
// against automation rules. Emission must NEVER break the calling operation.

export const EVENT_TYPES = [
  "customer.created",
  "customer.approved",
  "customer.suspended",
  "customer.tier_changed",
  "application.submitted",
  "application.approved",
  "application.declined",
  "order.created",
  "order.paid",
  "order.shipped",
  "order.delivered",
  "order.refunded",
  "payment.failed",
  "inventory.updated",
  "price.updated",
  "loyalty.earned",
  "loyalty.redeemed",
  "store_credit.created",
  "cart.abandoned",
  "customer.no_purchase",
  "webhook.failed",
  "automation.triggered",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export interface EmittedEvent {
  id: string;
  type: EventType;
  data: Record<string, unknown>;
}

export async function emitEvent(
  tenantId: string,
  type: EventType,
  data: Record<string, unknown>,
): Promise<string | null> {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return null;
    const event = await prisma.outboundEvent.create({
      data: { tenantId, type, data: data as Prisma.InputJsonValue },
    });

    await enqueueWebhookDeliveries({
      id: event.id,
      tenantId,
      type,
      payload: {
        id: event.id,
        type,
        tenant: tenant.slug,
        occurredAt: event.occurredAt.toISOString(),
        schemaVersion: PAYLOAD_SCHEMA_VERSION,
        data: data as Prisma.InputJsonValue,
      },
    });

    // Automations never run on their own output event, which also prevents
    // rule → automation.triggered → rule loops. Dynamic import breaks the
    // module cycle (automation actions emit events).
    if (type !== "automation.triggered") {
      const { runAutomationsForEvent } = await import("@/server/automation");
      await runAutomationsForEvent(tenantId, { id: event.id, type, data });
    }
    return event.id;
  } catch (error) {
    console.error(`[events] emit ${type} failed:`, error);
    return null;
  }
}
