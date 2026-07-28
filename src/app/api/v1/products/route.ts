import { prisma } from "@/lib/prisma";
import { apiJson, pageParams, requireApiKey, withApi } from "@/server/api-auth";

// GET /api/v1/products — product families with tags, synonyms, and SKUs.
export const GET = withApi(async (request, _context: unknown, requestId) => {
  const key = await requireApiKey(request, "read:catalog");
  const { take, cursor } = pageParams(request);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;

  const families = await prisma.productFamily.findMany({
    where: {
      tenantId: key.tenantId,
      ...(status ? { status: status as never } : {}),
    },
    include: {
      tagAssignments: { include: { tag: true } },
      synonyms: true,
      images: true,
      skus: true,
    },
    orderBy: { id: "asc" },
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = families.slice(0, take);

  return apiJson(
    {
      items: page.map((family) => ({
        id: family.id,
        name: family.name,
        slug: family.slug,
        description: family.description,
        status: family.status,
        tags: family.tagAssignments.map((a) => a.tag.name),
        synonyms: family.synonyms.map((s) => s.term),
        images: family.images.map((image) => image.url),
        skus: family.skus.map((sku) => ({
          id: sku.id,
          skuCode: sku.skuCode,
          name: sku.name,
          variantLabel: sku.variantLabel,
          basePrice: Number(sku.basePrice),
          status: sku.status,
          quantityOnHand: sku.quantityOnHand,
          lastSyncedAt: sku.lastSyncedAt?.toISOString() ?? null,
        })),
      })),
      nextCursor: families.length > take ? page[page.length - 1]?.id : null,
    },
    requestId,
  );
});
