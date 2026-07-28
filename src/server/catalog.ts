import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { Prisma } from "@/generated/prisma/client";
import type { LotStatus, ProductStatus } from "@/generated/prisma/client";

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

// ─── Families ────────────────────────────────────────────────────────────────

export async function createFamily(
  tenantId: string,
  input: { name: string; description?: string; slug?: string },
  actorUserId: string,
): Promise<{ id: string }> {
  const name = input.name.trim();
  if (!name) throw new Error("Family name is required.");
  const slug = (input.slug?.trim() || slugify(name)).toLowerCase();
  if (!SLUG_PATTERN.test(slug)) throw new Error("Invalid slug.");
  return prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.create({
      data: {
        tenantId,
        name,
        slug,
        description: input.description?.trim() || null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.family_created",
        entityType: "ProductFamily",
        entityId: family.id,
        newValue: { name, slug },
      },
      tx,
    );
    return { id: family.id };
  });
}

export async function updateFamily(
  tenantId: string,
  familyId: string,
  input: { name?: string; description?: string; status?: ProductStatus },
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.findFirst({
      where: { id: familyId, tenantId },
    });
    if (!family) throw new Error("Family not found.");
    const data: Prisma.ProductFamilyUpdateInput = {};
    if (input.name?.trim()) data.name = input.name.trim();
    if (input.description !== undefined) {
      data.description = input.description.trim() || null;
    }
    if (input.status) data.status = input.status;
    await tx.productFamily.update({ where: { id: family.id }, data });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.family_updated",
        entityType: "ProductFamily",
        entityId: family.id,
        oldValue: {
          name: family.name,
          description: family.description,
          status: family.status,
        },
        newValue: {
          name: input.name ?? family.name,
          description: input.description ?? family.description,
          status: input.status ?? family.status,
        },
      },
      tx,
    );
  });
}

// Replace-all setters for tags / synonyms / ingredients (comma-separated
// admin inputs). Tag and ingredient records are shared per tenant and
// find-or-created by name.
export async function setFamilyTags(
  tenantId: string,
  familyId: string,
  names: string[],
  actorUserId: string,
): Promise<void> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  await prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.findFirst({
      where: { id: familyId, tenantId },
    });
    if (!family) throw new Error("Family not found.");
    await tx.productTagAssignment.deleteMany({ where: { familyId } });
    for (const name of clean) {
      const tag = await tx.productTag.upsert({
        where: { tenantId_name: { tenantId, name } },
        update: {},
        create: { tenantId, name },
      });
      await tx.productTagAssignment.create({
        data: { tagId: tag.id, familyId },
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.family_tags_set",
        entityType: "ProductFamily",
        entityId: familyId,
        newValue: { tags: clean },
      },
      tx,
    );
  });
}

export async function setFamilyIngredients(
  tenantId: string,
  familyId: string,
  names: string[],
  actorUserId: string,
): Promise<void> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  await prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.findFirst({
      where: { id: familyId, tenantId },
    });
    if (!family) throw new Error("Family not found.");
    await tx.productIngredient.deleteMany({ where: { familyId } });
    for (const name of clean) {
      const ingredient = await tx.ingredient.upsert({
        where: { tenantId_name: { tenantId, name } },
        update: {},
        create: { tenantId, name },
      });
      await tx.productIngredient.create({
        data: { ingredientId: ingredient.id, familyId },
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.family_ingredients_set",
        entityType: "ProductFamily",
        entityId: familyId,
        newValue: { ingredients: clean },
      },
      tx,
    );
  });
}

export async function setFamilySynonyms(
  tenantId: string,
  familyId: string,
  terms: string[],
  actorUserId: string,
): Promise<void> {
  const clean = [...new Set(terms.map((t) => t.trim()).filter(Boolean))];
  await prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.findFirst({
      where: { id: familyId, tenantId },
    });
    if (!family) throw new Error("Family not found.");
    await tx.productSynonym.deleteMany({ where: { familyId } });
    if (clean.length) {
      await tx.productSynonym.createMany({
        data: clean.map((term) => ({ tenantId, familyId, term })),
      });
    }
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.family_synonyms_set",
        entityType: "ProductFamily",
        entityId: familyId,
        newValue: { synonyms: clean },
      },
      tx,
    );
  });
}

// ─── SKUs ────────────────────────────────────────────────────────────────────

export interface SkuInput {
  familyId?: string | null;
  name: string;
  skuCode: string;
  variantLabel?: string;
  strength?: string;
  vialSize?: string;
  basePrice: string;
  status?: ProductStatus;
  minQuantity?: number;
  quantityOnHand?: number;
  trackInventory?: boolean;
  sortOrder?: number;
}

function parsePrice(value: string): Prisma.Decimal {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("Price must be a non-negative number.");
  }
  return new Prisma.Decimal(parsed.toFixed(2));
}

export async function createSku(
  tenantId: string,
  input: SkuInput,
  actorUserId: string,
): Promise<{ id: string }> {
  const name = input.name.trim();
  const skuCode = input.skuCode.trim().toUpperCase();
  if (!name) throw new Error("SKU name is required.");
  if (!skuCode) throw new Error("SKU code is required.");
  const basePrice = parsePrice(input.basePrice);
  return prisma.$transaction(async (tx) => {
    if (input.familyId) {
      const family = await tx.productFamily.findFirst({
        where: { id: input.familyId, tenantId },
      });
      if (!family) throw new Error("Family not found.");
    }
    const sku = await tx.productSKU.create({
      data: {
        tenantId,
        familyId: input.familyId ?? null,
        name,
        skuCode,
        variantLabel: input.variantLabel?.trim() || null,
        strength: input.strength?.trim() || null,
        vialSize: input.vialSize?.trim() || null,
        basePrice,
        status: input.status ?? "ACTIVE",
        minQuantity: Math.max(1, input.minQuantity ?? 1),
        quantityOnHand: Math.max(0, input.quantityOnHand ?? 0),
        trackInventory: input.trackInventory ?? true,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.sku_created",
        entityType: "ProductSKU",
        entityId: sku.id,
        newValue: { name, skuCode, basePrice: basePrice.toString() },
      },
      tx,
    );
    return { id: sku.id };
  });
}

export async function updateSku(
  tenantId: string,
  skuId: string,
  input: Partial<SkuInput>,
  actorUserId: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const sku = await tx.productSKU.findFirst({
      where: { id: skuId, tenantId },
    });
    if (!sku) throw new Error("SKU not found.");
    const data: Prisma.ProductSKUUpdateInput = {};
    if (input.name?.trim()) data.name = input.name.trim();
    if (input.variantLabel !== undefined) {
      data.variantLabel = input.variantLabel?.trim() || null;
    }
    if (input.strength !== undefined) data.strength = input.strength?.trim() || null;
    if (input.vialSize !== undefined) data.vialSize = input.vialSize?.trim() || null;
    if (input.status) data.status = input.status;
    if (input.minQuantity !== undefined) {
      data.minQuantity = Math.max(1, input.minQuantity);
    }
    if (input.quantityOnHand !== undefined) {
      data.quantityOnHand = Math.max(0, input.quantityOnHand);
    }
    if (input.trackInventory !== undefined) {
      data.trackInventory = input.trackInventory;
    }
    if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;

    // Price changes get a dedicated audit action (codex §20.7)
    if (input.basePrice !== undefined) {
      const newPrice = parsePrice(input.basePrice);
      if (!newPrice.equals(sku.basePrice)) {
        data.basePrice = newPrice;
        await audit(
          {
            tenantId,
            actorUserId,
            action: "price.changed",
            entityType: "ProductSKU",
            entityId: sku.id,
            oldValue: { basePrice: sku.basePrice.toString() },
            newValue: { basePrice: newPrice.toString() },
            metadata: { scope: "standard" },
          },
          tx,
        );
      }
    }
    await tx.productSKU.update({ where: { id: sku.id }, data });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.sku_updated",
        entityType: "ProductSKU",
        entityId: sku.id,
        oldValue: { status: sku.status, name: sku.name },
        newValue: { status: input.status ?? sku.status, name: input.name ?? sku.name },
      },
      tx,
    );
  });
}

// ─── Bundles (§16) ───────────────────────────────────────────────────────────

export async function createBundle(
  tenantId: string,
  input: {
    name: string;
    skuCode: string;
    basePrice: string;
    components: { skuId: string; quantity: number }[];
  },
  actorUserId: string,
): Promise<{ id: string }> {
  if (!input.components.length) {
    throw new Error("A bundle needs at least one component.");
  }
  const basePrice = parsePrice(input.basePrice);
  return prisma.$transaction(async (tx) => {
    for (const component of input.components) {
      const sku = await tx.productSKU.findFirst({
        where: { id: component.skuId, tenantId, isBundle: false },
      });
      if (!sku) throw new Error("Component SKU not found.");
      if (component.quantity < 1) throw new Error("Component quantity must be ≥ 1.");
    }
    const bundle = await tx.productSKU.create({
      data: {
        tenantId,
        name: input.name.trim(),
        skuCode: input.skuCode.trim().toUpperCase(),
        basePrice,
        isBundle: true,
        trackInventory: false,
        components: {
          create: input.components.map((component) => ({
            componentSkuId: component.skuId,
            quantity: component.quantity,
          })),
        },
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.bundle_created",
        entityType: "ProductSKU",
        entityId: bundle.id,
        newValue: {
          name: input.name,
          components: input.components,
          basePrice: basePrice.toString(),
        },
      },
      tx,
    );
    return { id: bundle.id };
  });
}

// ─── Restrictions (§15) ──────────────────────────────────────────────────────

export async function addRestriction(
  tenantId: string,
  input: {
    customerOrgId: string;
    skuId?: string;
    familyId?: string;
    reason?: string;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.skuId && !input.familyId) {
    throw new Error("Restriction needs a SKU or a family.");
  }
  await prisma.$transaction(async (tx) => {
    const org = await tx.customerOrganization.findFirst({
      where: { id: input.customerOrgId, tenantId },
    });
    if (!org) throw new Error("Customer not found.");
    if (input.skuId) {
      const sku = await tx.productSKU.findFirst({
        where: { id: input.skuId, tenantId },
      });
      if (!sku) throw new Error("SKU not found.");
    }
    if (input.familyId) {
      const family = await tx.productFamily.findFirst({
        where: { id: input.familyId, tenantId },
      });
      if (!family) throw new Error("Family not found.");
    }
    const restriction = await tx.productRestriction.create({
      data: {
        tenantId,
        customerOrgId: input.customerOrgId,
        skuId: input.skuId ?? null,
        familyId: input.familyId ?? null,
        reason: input.reason?.trim() || null,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.restriction_added",
        entityType: "ProductRestriction",
        entityId: restriction.id,
        newValue: {
          customerOrgId: input.customerOrgId,
          skuId: input.skuId ?? null,
          familyId: input.familyId ?? null,
        },
      },
      tx,
    );
  });
}

export async function removeRestriction(
  tenantId: string,
  restrictionId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const restriction = await tx.productRestriction.findFirst({
      where: { id: restrictionId, tenantId },
    });
    if (!restriction) throw new Error("Restriction not found.");
    await tx.productRestriction.delete({ where: { id: restriction.id } });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.restriction_removed",
        entityType: "ProductRestriction",
        entityId: restriction.id,
        oldValue: {
          customerOrgId: restriction.customerOrgId,
          skuId: restriction.skuId,
          familyId: restriction.familyId,
        },
      },
      tx,
    );
  });
}

// ─── Documents & lots (§18) ─────────────────────────────────────────────────

export async function addDocument(
  tenantId: string,
  input: {
    name: string;
    url: string;
    familyId?: string;
    skuId?: string;
    lotId?: string;
    isCoa?: boolean;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.name.trim() || !input.url.trim()) {
    throw new Error("Document name and URL are required.");
  }
  await prisma.$transaction(async (tx) => {
    if (input.lotId) {
      const lot = await tx.lot.findFirst({
        where: { id: input.lotId, tenantId },
      });
      if (!lot) throw new Error("Lot not found.");
    }
    if (input.skuId) {
      const sku = await tx.productSKU.findFirst({
        where: { id: input.skuId, tenantId },
      });
      if (!sku) throw new Error("SKU not found.");
    }
    if (input.familyId) {
      const family = await tx.productFamily.findFirst({
        where: { id: input.familyId, tenantId },
      });
      if (!family) throw new Error("Family not found.");
    }
    const document = await tx.productDocument.create({
      data: {
        tenantId,
        name: input.name.trim(),
        url: input.url.trim(),
        familyId: input.familyId ?? null,
        skuId: input.skuId ?? null,
        lotId: input.lotId ?? null,
        isCoa: input.isCoa ?? false,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.document_added",
        entityType: "ProductDocument",
        entityId: document.id,
        newValue: { name: input.name, isCoa: input.isCoa ?? false },
      },
      tx,
    );
  });
}

// Lots are family-scoped (variants share lot numbers); skuId optionally
// narrows a lot to a single variant.
export async function upsertLot(
  tenantId: string,
  input: {
    familyId: string;
    skuId?: string;
    lotNumber: string;
    batchNumber?: string;
    quantity: number;
    manufacturedDate?: string;
    expirationDate?: string;
    status?: LotStatus;
    storageInstructions?: string;
  },
  actorUserId: string,
): Promise<void> {
  const lotNumber = input.lotNumber.trim();
  if (!lotNumber) throw new Error("Lot number is required.");
  await prisma.$transaction(async (tx) => {
    const family = await tx.productFamily.findFirst({
      where: { id: input.familyId, tenantId },
    });
    if (!family) throw new Error("Family not found.");
    if (input.skuId) {
      const sku = await tx.productSKU.findFirst({
        where: { id: input.skuId, tenantId, familyId: input.familyId },
      });
      if (!sku) throw new Error("Variant not found in this family.");
    }
    const data = {
      skuId: input.skuId ?? null,
      batchNumber: input.batchNumber?.trim() || null,
      quantity: Math.max(0, input.quantity),
      manufacturedDate: input.manufacturedDate
        ? new Date(input.manufacturedDate)
        : null,
      expirationDate: input.expirationDate
        ? new Date(input.expirationDate)
        : null,
      status: input.status ?? ("ACTIVE" as LotStatus),
      storageInstructions: input.storageInstructions?.trim() || null,
    };
    const lot = await tx.lot.upsert({
      where: {
        tenantId_familyId_lotNumber: {
          tenantId,
          familyId: input.familyId,
          lotNumber,
        },
      },
      update: data,
      create: { tenantId, familyId: input.familyId, lotNumber, ...data },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.lot_upserted",
        entityType: "Lot",
        entityId: lot.id,
        newValue: { lotNumber, quantity: data.quantity, status: data.status },
      },
      tx,
    );
  });
}

// ─── Images ─────────────────────────────────────────────────────────────────

export async function addImage(
  tenantId: string,
  input: {
    url: string;
    altText?: string;
    familyId?: string;
    skuId?: string;
    sortOrder?: number;
  },
  actorUserId: string,
): Promise<void> {
  if (!input.url.trim()) throw new Error("Image URL is required.");
  if (!input.familyId && !input.skuId) {
    throw new Error("An image needs a family or a SKU.");
  }
  await prisma.$transaction(async (tx) => {
    if (input.familyId) {
      const family = await tx.productFamily.findFirst({
        where: { id: input.familyId, tenantId },
      });
      if (!family) throw new Error("Family not found.");
    }
    if (input.skuId) {
      const sku = await tx.productSKU.findFirst({
        where: { id: input.skuId, tenantId },
      });
      if (!sku) throw new Error("SKU not found.");
    }
    const image = await tx.productImage.create({
      data: {
        tenantId,
        url: input.url.trim(),
        altText: input.altText?.trim() || null,
        familyId: input.familyId ?? null,
        skuId: input.skuId ?? null,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.image_added",
        entityType: "ProductImage",
        entityId: image.id,
        newValue: { url: input.url, familyId: input.familyId ?? null, skuId: input.skuId ?? null },
      },
      tx,
    );
  });
}

export async function removeImage(
  tenantId: string,
  imageId: string,
  actorUserId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const image = await tx.productImage.findFirst({
      where: { id: imageId, tenantId },
    });
    if (!image) throw new Error("Image not found.");
    await tx.productImage.delete({ where: { id: image.id } });
    await audit(
      {
        tenantId,
        actorUserId,
        action: "catalog.image_removed",
        entityType: "ProductImage",
        entityId: image.id,
        oldValue: { url: image.url },
      },
      tx,
    );
  });
}
