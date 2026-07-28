import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { generateToken } from "@/lib/crypto";
import type { Prisma, WebhookDelivery } from "@/generated/prisma/client";

// Webhook delivery (codex §53): HMAC-signed payloads, exponential backoff,
// attempt/response logging, replay, endpoint test. Deliveries are attempted by
// the jobs worker; enqueueing is done synchronously when an event is emitted.

const MAX_ATTEMPTS = 6;
const TIMEOUT_MS = 10_000;
export const SIGNATURE_HEADER = "x-gatehouse-signature";
export const PAYLOAD_SCHEMA_VERSION = "2026-07-01";

export function signWebhookBody(
  secret: string,
  timestamp: string,
  body: string,
): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

// Backoff: 1m, 4m, 16m, ~1h, ~4h between retries.
function nextAttemptDelayMs(attempts: number): number {
  return 60_000 * 4 ** (attempts - 1);
}

export async function createWebhookEndpoint(
  tenantId: string,
  input: { url: string; events: string[] },
  actorUserId: string,
): Promise<{ id: string; secret: string }> {
  const url = input.url.trim();
  if (!/^https?:\/\//.test(url)) {
    throw new Error("Webhook URL must start with http(s)://");
  }
  const secret = `whsec_${generateToken()}`;
  const endpoint = await prisma.webhookEndpoint.create({
    data: {
      tenantId,
      url,
      secret,
      events: input.events.length ? input.events : ["*"],
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "webhook.endpoint_created",
    entityType: "WebhookEndpoint",
    entityId: endpoint.id,
    newValue: { url, events: input.events },
  });
  return { id: endpoint.id, secret };
}

export async function setWebhookEndpointActive(
  tenantId: string,
  endpointId: string,
  isActive: boolean,
  actorUserId: string,
): Promise<void> {
  const endpoint = await prisma.webhookEndpoint.findFirst({
    where: { id: endpointId, tenantId },
  });
  if (!endpoint) throw new Error("Endpoint not found.");
  await prisma.webhookEndpoint.update({
    where: { id: endpoint.id },
    data: { isActive, ...(isActive ? { failureCount: 0 } : {}) },
  });
  await audit({
    tenantId,
    actorUserId,
    action: isActive ? "webhook.endpoint_enabled" : "webhook.endpoint_disabled",
    entityType: "WebhookEndpoint",
    entityId: endpoint.id,
  });
}

function endpointSubscribes(events: unknown, type: string): boolean {
  const list = Array.isArray(events) ? (events as string[]) : [];
  return list.includes("*") || list.includes(type);
}

// Called from emitEvent: fan the event out to subscribed active endpoints.
export async function enqueueWebhookDeliveries(event: {
  id: string;
  tenantId: string;
  type: string;
  payload: Prisma.InputJsonValue;
}): Promise<number> {
  const endpoints = await prisma.webhookEndpoint.findMany({
    where: { tenantId: event.tenantId, isActive: true },
  });
  const matching = endpoints.filter((e) => endpointSubscribes(e.events, event.type));
  if (matching.length === 0) return 0;
  await prisma.webhookDelivery.createMany({
    data: matching.map((endpoint) => ({
      tenantId: event.tenantId,
      endpointId: endpoint.id,
      eventId: event.id,
      eventType: event.type,
      payload: event.payload,
    })),
  });
  return matching.length;
}

interface AttemptOutcome {
  ok: boolean;
  responseCode: number | null;
  responseExcerpt: string;
}

async function performRequest(
  url: string,
  secret: string,
  body: string,
): Promise<AttemptOutcome> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-gatehouse-timestamp": timestamp,
        [SIGNATURE_HEADER]: signWebhookBody(secret, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text().catch(() => "");
    return {
      ok: response.ok,
      responseCode: response.status,
      responseExcerpt: text.slice(0, 500),
    };
  } catch (error) {
    return {
      ok: false,
      responseCode: null,
      responseExcerpt:
        error instanceof Error ? error.message.slice(0, 500) : "request failed",
    };
  }
}

async function recordAttempt(
  delivery: WebhookDelivery,
  outcome: AttemptOutcome,
): Promise<void> {
  const attempts = delivery.attempts + 1;
  if (outcome.ok) {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "SUCCESS",
        attempts,
        lastAttemptAt: new Date(),
        responseCode: outcome.responseCode,
        responseExcerpt: outcome.responseExcerpt,
      },
    });
    await prisma.webhookEndpoint.update({
      where: { id: delivery.endpointId },
      data: { lastSuccessAt: new Date(), failureCount: 0 },
    });
    return;
  }
  const exhausted = attempts >= MAX_ATTEMPTS;
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: exhausted ? "FAILED" : "PENDING",
      attempts,
      lastAttemptAt: new Date(),
      nextAttemptAt: exhausted
        ? delivery.nextAttemptAt
        : new Date(Date.now() + nextAttemptDelayMs(attempts)),
      responseCode: outcome.responseCode,
      responseExcerpt: outcome.responseExcerpt,
    },
  });
  if (exhausted) {
    await prisma.webhookEndpoint.update({
      where: { id: delivery.endpointId },
      data: { failureCount: { increment: 1 } },
    });
    // Failure alert (codex §53.1) — emitted as an event so it can drive
    // automations/notifications; webhook fan-out excludes self-referential
    // delivery storms because automations skip this event type re-entrantly.
    const { emitEvent } = await import("@/server/events");
    await emitEvent(delivery.tenantId, "webhook.failed", {
      endpointId: delivery.endpointId,
      deliveryId: delivery.id,
      eventType: delivery.eventType,
      responseCode: outcome.responseCode,
    });
  }
}

// Worker entry: attempt everything due, oldest first.
export async function attemptDueDeliveries(limit = 50): Promise<number> {
  const due = await prisma.webhookDelivery.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: new Date() } },
    include: { endpoint: true },
    orderBy: { nextAttemptAt: "asc" },
    take: limit,
  });
  for (const delivery of due) {
    if (!delivery.endpoint.isActive) {
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: { status: "FAILED", responseExcerpt: "endpoint disabled" },
      });
      continue;
    }
    const outcome = await performRequest(
      delivery.endpoint.url,
      delivery.endpoint.secret,
      JSON.stringify(delivery.payload),
    );
    await recordAttempt(delivery, outcome);
  }
  return due.length;
}

export async function replayDelivery(
  tenantId: string,
  deliveryId: string,
  actorUserId: string,
): Promise<void> {
  const delivery = await prisma.webhookDelivery.findFirst({
    where: { id: deliveryId, tenantId },
  });
  if (!delivery) throw new Error("Delivery not found.");
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date() },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "webhook.delivery_replayed",
    entityType: "WebhookDelivery",
    entityId: delivery.id,
  });
}

// Synchronous endpoint test (codex §53.1): sends a ping and returns the result
// without recording a delivery row.
export async function testEndpoint(
  tenantId: string,
  endpointId: string,
): Promise<AttemptOutcome> {
  const endpoint = await prisma.webhookEndpoint.findFirst({
    where: { id: endpointId, tenantId },
  });
  if (!endpoint) throw new Error("Endpoint not found.");
  const body = JSON.stringify({
    id: `test_${Date.now()}`,
    type: "test.ping",
    occurredAt: new Date().toISOString(),
    schemaVersion: PAYLOAD_SCHEMA_VERSION,
    data: { message: "Gatehouse webhook test" },
  });
  return performRequest(endpoint.url, endpoint.secret, body);
}
