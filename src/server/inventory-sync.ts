import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import type { InventorySyncMode } from "@/generated/prisma/client";

// External inventory synchronization (codex §17.2). Quantities are always a
// local cache; EXTERNAL tenants refresh it from a JSON feed on a schedule
// (worker) or by API push. Storefront reads never hit the external system.

export async function getInventorySyncConfig(tenantId: string) {
  return prisma.inventorySyncConfig.findUnique({ where: { tenantId } });
}

export async function updateInventorySyncConfig(
  tenantId: string,
  input: { mode: InventorySyncMode; feedUrl?: string; intervalMinutes?: number },
  actorUserId: string,
): Promise<void> {
  if (input.mode === "EXTERNAL" && input.feedUrl && !/^https?:\/\//.test(input.feedUrl)) {
    throw new Error("Feed URL must start with http(s)://");
  }
  await prisma.inventorySyncConfig.upsert({
    where: { tenantId },
    update: {
      mode: input.mode,
      feedUrl: input.feedUrl?.trim() || null,
      intervalMinutes: Math.max(5, input.intervalMinutes ?? 30),
    },
    create: {
      tenantId,
      mode: input.mode,
      feedUrl: input.feedUrl?.trim() || null,
      intervalMinutes: Math.max(5, input.intervalMinutes ?? 30),
    },
  });
  await audit({
    tenantId,
    actorUserId,
    action: "inventory.sync_config_updated",
    entityType: "InventorySyncConfig",
    entityId: tenantId,
    newValue: { mode: input.mode, feedUrl: input.feedUrl ?? null },
  });
}

export interface InventoryItemUpdate {
  sku: string;
  quantity: number;
}

// Shared by the feed sync and the API PATCH path: applies cached quantities,
// returning applied count + unknown-SKU mismatches.
export async function applyExternalInventory(
  tenantId: string,
  items: InventoryItemUpdate[],
  source: string,
  actorUserId: string | null,
): Promise<{ updated: number; mismatches: string[] }> {
  let updated = 0;
  const mismatches: string[] = [];
  for (const item of items) {
    const skuCode = String(item.sku ?? "").trim().toUpperCase();
    const quantity = Number(item.quantity);
    if (!skuCode || !Number.isInteger(quantity) || quantity < 0) {
      mismatches.push(`invalid row: ${JSON.stringify(item).slice(0, 100)}`);
      continue;
    }
    const sku = await prisma.productSKU.findUnique({
      where: { tenantId_skuCode: { tenantId, skuCode } },
    });
    if (!sku) {
      mismatches.push(`unknown SKU: ${skuCode}`);
      continue;
    }
    if (sku.quantityOnHand !== quantity) {
      await prisma.inventoryAdjustment.create({
        data: {
          tenantId,
          skuId: sku.id,
          delta: quantity - sku.quantityOnHand,
          reason: "MANUAL",
          note: `external sync (${source})`,
          actorUserId,
        },
      });
    }
    await prisma.productSKU.update({
      where: { id: sku.id },
      data: { quantityOnHand: quantity, lastSyncedAt: new Date() },
    });
    updated += 1;
  }
  return { updated, mismatches };
}

export async function runInventorySync(
  tenantId: string,
  source: "scheduled" | "manual",
  actorUserId: string | null,
): Promise<{ status: string; updated: number; mismatches: string[] }> {
  const config = await getInventorySyncConfig(tenantId);
  if (!config || config.mode !== "EXTERNAL" || !config.feedUrl) {
    throw new Error("External inventory sync is not configured.");
  }
  const log = await prisma.inventorySyncLog.create({
    data: { tenantId, source, status: "RUNNING" },
  });
  let status = "SUCCESS";
  let updated = 0;
  let mismatches: string[] = [];
  try {
    const response = await fetch(config.feedUrl, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
    const body = (await response.json()) as unknown;
    if (!Array.isArray(body)) {
      throw new Error('Feed must be a JSON array of {"sku", "quantity"}.');
    }
    const applied = await applyExternalInventory(
      tenantId,
      body as InventoryItemUpdate[],
      source,
      actorUserId,
    );
    updated = applied.updated;
    mismatches = applied.mismatches;
    if (mismatches.length > 0) status = "PARTIAL";
    if (updated > 0) {
      await emitEvent(tenantId, "inventory.updated", {
        source: `sync:${source}`,
        updated,
        mismatches: mismatches.length,
      });
    }
  } catch (error) {
    status = "ERROR";
    mismatches = [error instanceof Error ? error.message : "sync failed"];
  }
  await prisma.inventorySyncLog.update({
    where: { id: log.id },
    data: {
      status,
      itemsUpdated: updated,
      mismatches,
      finishedAt: new Date(),
    },
  });
  await prisma.inventorySyncConfig.update({
    where: { tenantId },
    data: { lastRunAt: new Date(), lastStatus: status },
  });
  return { status, updated, mismatches };
}
