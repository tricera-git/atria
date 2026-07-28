import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { emitEvent } from "@/server/events";
import { applyExternalInventory } from "@/server/inventory-sync";
import {
  ApiError,
  apiJson,
  requireApiKey,
  withApi,
} from "@/server/api-auth";

// PATCH /api/v1/inventory/:sku — external systems push cached quantities
// (codex §17.2, §52). Body: { "quantity": 40 }
export const PATCH = withApi(
  async (
    request,
    context: { params: Promise<{ sku: string }> },
    requestId,
  ) => {
    const key = await requireApiKey(request, "write:inventory");
    const { sku } = await context.params;
    const body = (await request.json().catch(() => null)) as {
      quantity?: unknown;
    } | null;
    if (!body || !Number.isInteger(body.quantity) || (body.quantity as number) < 0) {
      throw new ApiError(
        400,
        "invalid_body",
        'Body must be {"quantity": <non-negative integer>}.',
      );
    }
    const result = await applyExternalInventory(
      key.tenantId,
      [{ sku, quantity: body.quantity as number }],
      "api",
      null,
    );
    if (result.updated === 0) {
      throw new ApiError(404, "unknown_sku", `SKU "${sku}" not found.`);
    }
    const record = await prisma.productSKU.findUnique({
      where: {
        tenantId_skuCode: {
          tenantId: key.tenantId,
          skuCode: sku.toUpperCase(),
        },
      },
    });
    await audit({
      tenantId: key.tenantId,
      actorType: "SYSTEM",
      action: "inventory.api_update",
      entityType: "ProductSKU",
      entityId: record?.id ?? sku,
      newValue: { quantity: body.quantity as number },
      metadata: { apiKeyId: key.id, requestId },
    });
    await emitEvent(key.tenantId, "inventory.updated", {
      source: "api",
      skuCodes: [sku.toUpperCase()],
      quantity: body.quantity,
    });
    return apiJson(
      {
        skuCode: record?.skuCode,
        quantityOnHand: record?.quantityOnHand,
        lastSyncedAt: record?.lastSyncedAt?.toISOString() ?? null,
      },
      requestId,
    );
  },
);
