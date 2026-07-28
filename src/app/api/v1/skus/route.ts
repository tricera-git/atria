import { prisma } from "@/lib/prisma";
import { apiJson, pageParams, requireApiKey, withApi } from "@/server/api-auth";

// GET /api/v1/skus — flat SKU list with inventory and pricing basics.
export const GET = withApi(async (request, _context: unknown, requestId) => {
  const key = await requireApiKey(request, "read:catalog");
  const { take, cursor } = pageParams(request);
  const url = new URL(request.url);
  const skuCode = url.searchParams.get("sku_code") ?? undefined;

  const skus = await prisma.productSKU.findMany({
    where: {
      tenantId: key.tenantId,
      ...(skuCode ? { skuCode: skuCode.toUpperCase() } : {}),
    },
    include: { family: true, tierPrices: { include: { tier: true } } },
    orderBy: { id: "asc" },
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = skus.slice(0, take);

  return apiJson(
    {
      items: page.map((sku) => ({
        id: sku.id,
        skuCode: sku.skuCode,
        name: sku.name,
        family: sku.family?.slug ?? null,
        variantLabel: sku.variantLabel,
        strength: sku.strength,
        vialSize: sku.vialSize,
        basePrice: Number(sku.basePrice),
        tierPrices: sku.tierPrices.map((tp) => ({
          tier: tp.tier.name,
          price: Number(tp.price),
        })),
        status: sku.status,
        minQuantity: sku.minQuantity,
        isBundle: sku.isBundle,
        trackInventory: sku.trackInventory,
        quantityOnHand: sku.quantityOnHand,
        lastSyncedAt: sku.lastSyncedAt?.toISOString() ?? null,
      })),
      nextCursor: skus.length > take ? page[page.length - 1]?.id : null,
    },
    requestId,
  );
});
