import { prisma } from "@/lib/prisma";
import { updateSku } from "@/server/catalog";
import { setTierPrice } from "@/server/pricing-admin";
import { emitEvent } from "@/server/events";
import {
  ApiError,
  apiJson,
  requireApiKey,
  withApi,
} from "@/server/api-auth";

// PATCH /api/v1/pricing/:sku — update standard and/or tier prices (codex §52).
// Body: { "basePrice": "72.00", "tierPrices": { "Gold": "68.00" } }
// Price changes flow through the same audited services the admin UI uses.
export const PATCH = withApi(
  async (
    request,
    context: { params: Promise<{ sku: string }> },
    requestId,
  ) => {
    const key = await requireApiKey(request, "write:pricing");
    const { sku } = await context.params;
    const body = (await request.json().catch(() => null)) as {
      basePrice?: unknown;
      tierPrices?: Record<string, unknown>;
    } | null;
    if (!body || (body.basePrice === undefined && !body.tierPrices)) {
      throw new ApiError(
        400,
        "invalid_body",
        'Body must include "basePrice" and/or "tierPrices".',
      );
    }
    const record = await prisma.productSKU.findUnique({
      where: {
        tenantId_skuCode: {
          tenantId: key.tenantId,
          skuCode: sku.toUpperCase(),
        },
      },
    });
    if (!record) throw new ApiError(404, "unknown_sku", `SKU "${sku}" not found.`);

    if (body.basePrice !== undefined) {
      // API writes audit with a null actor (SYSTEM); the key id is in the event
      await updateSku(
        key.tenantId,
        record.id,
        { basePrice: String(body.basePrice) },
        null,
      );
    }
    const applied: Record<string, number> = {};
    if (body.tierPrices) {
      for (const [tierName, price] of Object.entries(body.tierPrices)) {
        const tier = await prisma.tier.findFirst({
          where: {
            tenantId: key.tenantId,
            name: { equals: tierName, mode: "insensitive" },
          },
        });
        if (!tier) {
          throw new ApiError(400, "unknown_tier", `Tier "${tierName}" not found.`);
        }
        await setTierPrice(
          key.tenantId,
          tier.id,
          record.id,
          price === null ? null : String(price),
          null!,
        );
        if (price !== null) applied[tier.name] = Number(price);
      }
    }
    await emitEvent(key.tenantId, "price.updated", {
      source: "api",
      skuCodes: [record.skuCode],
      basePrice: body.basePrice !== undefined ? Number(body.basePrice) : undefined,
      tierPrices: applied,
    });
    const updated = await prisma.productSKU.findUnique({
      where: { id: record.id },
      include: { tierPrices: { include: { tier: true } } },
    });
    return apiJson(
      {
        skuCode: updated?.skuCode,
        basePrice: Number(updated?.basePrice),
        tierPrices: updated?.tierPrices.map((tp) => ({
          tier: tp.tier.name,
          price: Number(tp.price),
        })),
      },
      requestId,
    );
  },
);
