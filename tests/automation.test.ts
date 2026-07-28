// Phase H: automation engine (once-on-crossing, gated mutating actions),
// webhook delivery (signing, backoff, replay), API keys (hashing, scopes,
// revocation), and inventory sync — with fetch stubbed for network paths.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTenant } from "@/server/tenants";
import { createTier } from "@/server/pricing-admin";
import { emitEvent } from "@/server/events";
import {
  evaluateConditions,
  saveAutomationRule,
} from "@/server/automation";
import {
  attemptDueDeliveries,
  createWebhookEndpoint,
  replayDelivery,
  signWebhookBody,
} from "@/server/webhooks";
import { createApiKey, revokeApiKey, verifyApiKey } from "@/server/api-keys";
import {
  runInventorySync,
  updateInventorySyncConfig,
} from "@/server/inventory-sync";
import { createFamily, createSku } from "@/server/catalog";

const RUN = `ph${Date.now()}`;
let tenantId: string;
let actorId: string;
let orgId: string;

beforeAll(async () => {
  const actor = await prisma.user.create({
    data: { email: `${RUN}-actor@test.local`, name: "Phase H Actor" },
  });
  actorId = actor.id;
  tenantId = (
    await createTenant({ name: "PH T", slug: `${RUN}-t`, actorUserId: actorId })
  ).id;
  await createTier(tenantId, { name: "Gold", rank: 10 }, actorId);
  const org = await prisma.customerOrganization.create({
    data: { tenantId, legalName: "Automation Org", status: "ACTIVE" },
  });
  orgId = org.id;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("condition evaluation", () => {
  it("compares numbers, strings, and list membership", () => {
    const ctx = {
      lifetime_sales: 120_000,
      customer_tier: "Gold",
      sku_codes: ["BPC-157-10MG", "TB-500-5MG"],
      customer_tags: ["VIP"],
    };
    expect(
      evaluateConditions(
        [
          { field: "lifetime_sales", op: ">=", value: "100000" },
          { field: "customer_tier", op: "=", value: "gold" },
          { field: "sku_code", op: "=", value: "bpc-157-10mg" },
          { field: "customer_tag", op: "=", value: "VIP" },
        ],
        ctx,
      ),
    ).toBe(true);
    expect(
      evaluateConditions(
        [{ field: "lifetime_sales", op: "<", value: "100000" }],
        ctx,
      ),
    ).toBe(false);
    // Missing context value never matches
    expect(
      evaluateConditions([{ field: "order_total", op: ">=", value: "1" }], ctx),
    ).toBe(false);
  });
});

describe("automation engine", () => {
  it("fires once per subject on threshold crossing, and records execution", async () => {
    await saveAutomationRule(
      tenantId,
      {
        name: "Tag on any order",
        trigger: "order.paid",
        conditions: [],
        actions: [{ type: "add_customer_tag", config: "repeat-buyer" }],
        fireOnce: true,
      },
      actorId,
    );

    await emitEvent(tenantId, "order.paid", { customerOrgId: orgId, total: 50 });
    await emitEvent(tenantId, "order.paid", { customerOrgId: orgId, total: 60 });

    const executions = await prisma.automationExecution.findMany({
      where: { tenantId },
      include: { rule: true },
    });
    const tagRuns = executions.filter((e) => e.rule.name === "Tag on any order");
    expect(tagRuns).toHaveLength(1); // once-on-crossing

    const org = await prisma.customerOrganization.findUniqueOrThrow({
      where: { id: orgId },
    });
    expect(org.tags).toContain("repeat-buyer");
  });

  it("skips mutating actions until the tenant enables them, then audits before/after", async () => {
    await saveAutomationRule(
      tenantId,
      {
        name: "Auto-gold",
        trigger: "loyalty.earned",
        conditions: [],
        actions: [{ type: "change_tier", config: "Gold" }],
        fireOnce: false,
      },
      actorId,
    );

    await emitEvent(tenantId, "loyalty.earned", { customerOrgId: orgId, points: 10 });
    let org = await prisma.customerOrganization.findUniqueOrThrow({
      where: { id: orgId },
      include: { tier: true },
    });
    expect(org.tier).toBeNull(); // mutating disabled → skipped

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { automationMutatingEnabled: true },
    });
    await emitEvent(tenantId, "loyalty.earned", { customerOrgId: orgId, points: 10 });
    org = await prisma.customerOrganization.findUniqueOrThrow({
      where: { id: orgId },
      include: { tier: true },
    });
    expect(org.tier?.name).toBe("Gold");

    const auditRow = await prisma.auditLog.findFirst({
      where: { tenantId, action: "automation.mutating_action" },
    });
    expect(auditRow).toBeTruthy();
    expect(auditRow?.newValue).toMatchObject({ tier: "Gold" });
  });
});

describe("webhooks", () => {
  it("signs deliveries, retries with backoff, and replays after exhaustion", async () => {
    const { id: endpointId, secret } = await createWebhookEndpoint(
      tenantId,
      { url: "https://hooks.test.local/gatehouse", events: ["store_credit.created"] },
      actorId,
    );

    const calls: { url: string; headers: Headers; body: string }[] = [];
    let respondOk = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          headers: new Headers(init?.headers),
          body: String(init?.body),
        });
        return new Response(respondOk ? "ok" : "boom", {
          status: respondOk ? 200 : 500,
        });
      }),
    );

    await emitEvent(tenantId, "store_credit.created", {
      customerOrgId: orgId,
      amount: 25,
    });
    let delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { endpointId },
    });
    expect(delivery.status).toBe("PENDING");

    // First attempt fails → still pending with backed-off nextAttemptAt
    await attemptDueDeliveries();
    delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { id: delivery.id },
    });
    expect(delivery.attempts).toBe(1);
    expect(delivery.status).toBe("PENDING");
    expect(delivery.responseCode).toBe(500);
    expect(delivery.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 30_000);

    // The request was HMAC-signed over timestamp.body
    const call = calls[0];
    const timestamp = call.headers.get("x-gatehouse-timestamp")!;
    expect(call.headers.get("x-gatehouse-signature")).toBe(
      signWebhookBody(secret, timestamp, call.body),
    );
    const payload = JSON.parse(call.body);
    expect(payload.type).toBe("store_credit.created");
    expect(payload.id).toBeTruthy(); // stable event id for dedupe

    // Exhaust the remaining attempts → FAILED
    for (let i = 0; i < 5; i += 1) {
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: { nextAttemptAt: new Date(0) },
      });
      await attemptDueDeliveries();
    }
    delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { id: delivery.id },
    });
    expect(delivery.status).toBe("FAILED");
    expect(delivery.attempts).toBe(6);

    // Replay + a now-healthy endpoint → SUCCESS
    respondOk = true;
    await replayDelivery(tenantId, delivery.id, actorId);
    await attemptDueDeliveries();
    delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { id: delivery.id },
    });
    expect(delivery.status).toBe("SUCCESS");
  });
});

describe("api keys", () => {
  it("verifies by hash, enforces revocation, and stores no plaintext", async () => {
    const { key } = await createApiKey(
      tenantId,
      { name: "Test key", scopes: ["read:catalog", "write:inventory"] },
      actorId,
    );
    expect(key.startsWith("gh_live_")).toBe(true);

    const verified = await verifyApiKey(key);
    expect(verified?.tenantId).toBe(tenantId);
    expect(verified?.scopes).toContain("write:inventory");

    const record = await prisma.apiKey.findFirstOrThrow({
      where: { id: verified!.id },
    });
    expect(record.secretHash).not.toContain(key.slice(20));

    await revokeApiKey(tenantId, verified!.id, actorId);
    expect(await verifyApiKey(key)).toBeNull();
    expect(await verifyApiKey("gh_live_not_a_key")).toBeNull();
  });
});

describe("inventory sync", () => {
  it("applies feed quantities to matching SKUs and logs mismatches", async () => {
    const family = await createFamily(tenantId, { name: `${RUN} Fam` }, actorId);
    const sku = await createSku(
      tenantId,
      {
        familyId: family.id,
        name: "Sync Item",
        skuCode: `${RUN}-SYNC-1`,
        basePrice: "10.00",
        quantityOnHand: 5,
      },
      actorId,
    );
    await updateInventorySyncConfig(
      tenantId,
      { mode: "EXTERNAL", feedUrl: "https://feed.test.local/inv.json" },
      actorId,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json([
          { sku: `${RUN}-SYNC-1`, quantity: 42 },
          { sku: "NOT-A-SKU", quantity: 1 },
        ]),
      ),
    );

    const result = await runInventorySync(tenantId, "manual", actorId);
    expect(result.status).toBe("PARTIAL");
    expect(result.updated).toBe(1);
    expect(result.mismatches[0]).toContain("NOT-A-SKU");

    const updated = await prisma.productSKU.findUniqueOrThrow({
      where: { id: sku.id },
    });
    expect(updated.quantityOnHand).toBe(42);
    expect(updated.lastSyncedAt).toBeTruthy();
    const adjustment = await prisma.inventoryAdjustment.findFirst({
      where: { skuId: sku.id },
      orderBy: { createdAt: "desc" },
    });
    expect(adjustment?.delta).toBe(37);
  });
});
