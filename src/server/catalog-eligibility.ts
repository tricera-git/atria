import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

// Customer-facing catalog eligibility (codex §15): products are available to
// all approved customers unless explicitly restricted. HIDDEN and DISCONTINUED
// never show; other statuses render with availability messaging.

export const CUSTOMER_INVISIBLE_STATUSES = ["HIDDEN", "DISCONTINUED"] as const;

export function skuVisibilityWhere(
  tenantId: string,
  customerOrgId: string,
): Prisma.ProductSKUWhereInput {
  return {
    tenantId,
    status: { notIn: [...CUSTOMER_INVISIBLE_STATUSES] },
    restrictions: { none: { customerOrgId } },
    OR: [
      { familyId: null },
      {
        family: {
          status: { notIn: [...CUSTOMER_INVISIBLE_STATUSES] },
          restrictions: { none: { customerOrgId } },
        },
      },
    ],
  };
}

// Families visible to the org (at least the family itself is not hidden or
// org-restricted). Individual SKU restrictions filter within the family page.
export async function visibleFamilies(tenantId: string, customerOrgId: string) {
  return prisma.productFamily.findMany({
    where: {
      tenantId,
      status: { notIn: [...CUSTOMER_INVISIBLE_STATUSES] },
      restrictions: { none: { customerOrgId } },
    },
    include: {
      tagAssignments: { include: { tag: true } },
      images: { orderBy: { sortOrder: "asc" }, take: 1 },
      _count: { select: { skus: true } },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function visibleFamilyDetail(
  tenantId: string,
  customerOrgId: string,
  slug: string,
) {
  const family = await prisma.productFamily.findFirst({
    where: {
      tenantId,
      slug,
      status: { notIn: [...CUSTOMER_INVISIBLE_STATUSES] },
      restrictions: { none: { customerOrgId } },
    },
    include: {
      tagAssignments: { include: { tag: true } },
      ingredients: { include: { ingredient: true } },
      documents: { where: { lotId: null } },
      images: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!family) return null;
  const skus = await prisma.productSKU.findMany({
    where: {
      ...skuVisibilityWhere(tenantId, customerOrgId),
      familyId: family.id,
    },
    orderBy: [{ sortOrder: "asc" }, { basePrice: "asc" }],
    include: { documents: true, images: { orderBy: { sortOrder: "asc" } } },
  });
  return { family, skus };
}

// Standalone sellable bundles visible to the org.
export async function visibleBundles(tenantId: string, customerOrgId: string) {
  return prisma.productSKU.findMany({
    where: { ...skuVisibilityWhere(tenantId, customerOrgId), isBundle: true },
    include: {
      components: { include: { component: true } },
    },
    orderBy: { name: "asc" },
  });
}

// Deterministic complementary recommendations (§36): configured family →
// family links, honoring the viewer's eligibility and never recommending
// families with no in-stock visible SKUs.
export async function complementaryFamilies(
  tenantId: string,
  customerOrgId: string,
  familyId: string,
) {
  const links = await prisma.complementaryProduct.findMany({
    where: { tenantId, familyId },
    include: { recommended: true },
  });
  const results = [];
  for (const link of links) {
    const family = await prisma.productFamily.findFirst({
      where: {
        id: link.recommendedFamilyId,
        tenantId,
        status: { notIn: [...CUSTOMER_INVISIBLE_STATUSES] },
        restrictions: { none: { customerOrgId } },
      },
    });
    if (!family) continue;
    const inStockSku = await prisma.productSKU.findFirst({
      where: {
        AND: [
          skuVisibilityWhere(tenantId, customerOrgId),
          {
            familyId: family.id,
            status: "ACTIVE",
            OR: [{ trackInventory: false }, { quantityOnHand: { gt: 0 } }],
          },
        ],
      },
    });
    if (!inStockSku) continue; // do not recommend out-of-stock items (§36)
    results.push(family);
  }
  return results;
}

export function availabilityLabel(status: string, quantityOnHand: number, trackInventory: boolean): string {
  switch (status) {
    case "COMING_SOON":
      return "Coming soon";
    case "BACKORDERED":
      return "Backordered";
    case "OUT_OF_STOCK":
      return "Out of stock";
    case "RESTRICTED":
      return "Restricted";
    default:
      if (trackInventory && quantityOnHand <= 0) return "Out of stock";
      return "In stock";
  }
}
