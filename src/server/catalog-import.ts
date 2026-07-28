import { prisma } from "@/lib/prisma";
import { audit } from "@/server/audit";
import { parseCsvRecords, toCsv } from "@/lib/csv";
import {
  createFamily,
  createSku,
  setFamilyIngredients,
  setFamilySynonyms,
  setFamilyTags,
  updateFamily,
  updateSku,
  addImage,
} from "@/server/catalog";
import { setTierPrice } from "@/server/pricing-admin";
import type { ProductStatus } from "@/generated/prisma/client";

// CSV product import (one row per SKU; family columns repeat per row).
// Every product field is importable: family name/slug/description/status/
// sort order, tags/synonyms/ingredients, family + SKU images, all SKU fields,
// and one tier price column per configured tier. SKUs are matched by sku_code
// (update if it exists, create otherwise); families by slug.

const PRODUCT_STATUSES = new Set([
  "ACTIVE",
  "HIDDEN",
  "COMING_SOON",
  "BACKORDERED",
  "DISCONTINUED",
  "RESTRICTED",
  "OUT_OF_STOCK",
]);

const FIXED_COLUMNS = [
  "family_name",
  "family_slug",
  "family_description",
  "family_status",
  "family_sort_order",
  "tags",
  "synonyms",
  "ingredients",
  "family_image_urls",
  "sku_code",
  "sku_name",
  "variant_label",
  "strength",
  "vial_size",
  "base_price",
  "sku_status",
  "min_quantity",
  "track_inventory",
  "quantity_on_hand",
  "sku_sort_order",
  "sku_image_urls",
];

function normalizeTierColumn(tierName: string): string {
  return `tier_price_${tierName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function parseBool(value: string, column: string): boolean {
  const v = value.toLowerCase();
  if (["true", "yes", "y", "1"].includes(v)) return true;
  if (["false", "no", "n", "0"].includes(v)) return false;
  throw new Error(`${column} must be true or false (got "${value}").`);
}

function parseIntStrict(value: string, column: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${column} must be a non-negative whole number.`);
  }
  return parsed;
}

function parseStatus(value: string, column: string): ProductStatus {
  const status = value.toUpperCase().replace(/[\s-]+/g, "_");
  if (!PRODUCT_STATUSES.has(status)) {
    throw new Error(
      `${column} "${value}" is not a valid status (${[...PRODUCT_STATUSES].join(", ")}).`,
    );
  }
  return status as ProductStatus;
}

function splitList(value: string): string[] {
  return value
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export interface ImportRowResult {
  line: number;
  skuCode: string;
  ok: boolean;
  action: "created" | "updated" | "error";
  detail: string;
}

export interface ImportResult {
  ok: boolean;
  error?: string;
  created: number;
  updated: number;
  failed: number;
  rows: ImportRowResult[];
}

// Builds the per-tenant template, including one tier-price column per tier.
export async function buildImportTemplate(tenantId: string): Promise<string> {
  const tiers = await prisma.tier.findMany({
    where: { tenantId },
    orderBy: { rank: "asc" },
  });
  const headers = [...FIXED_COLUMNS, ...tiers.map((t) => normalizeTierColumn(t.name))];
  const example: Record<string, string> = {
    family_name: "BPC-157",
    family_slug: "bpc-157",
    family_description: "Body Protection Compound peptide",
    family_status: "ACTIVE",
    family_sort_order: "10",
    tags: "peptide;recovery",
    synonyms: "body protection compound;bpc",
    ingredients: "BPC-157",
    family_image_urls: "https://example.com/bpc-157.jpg",
    sku_code: "BPC-157-10MG",
    sku_name: "BPC-157 10mg",
    variant_label: "10mg",
    strength: "10mg",
    vial_size: "3ml",
    base_price: "75.00",
    sku_status: "ACTIVE",
    min_quantity: "1",
    track_inventory: "true",
    quantity_on_hand: "100",
    sku_sort_order: "10",
    sku_image_urls: "https://example.com/bpc-157-10mg.jpg",
  };
  tiers.forEach((tier, index) => {
    example[normalizeTierColumn(tier.name)] = (70 - index * 2).toFixed(2);
  });
  return toCsv([headers, headers.map((h) => example[h] ?? "")]);
}

export async function importProducts(
  tenantId: string,
  csvText: string,
  actorUserId: string,
): Promise<ImportResult> {
  const empty = { created: 0, updated: 0, failed: 0, rows: [] };
  if (!csvText.trim()) {
    return { ok: false, error: "Upload a CSV file or paste CSV rows first.", ...empty };
  }
  const { headers, records } = parseCsvRecords(csvText);
  if (!headers.includes("sku_code")) {
    return {
      ok: false,
      error: 'The CSV needs a "sku_code" column (download the template for the exact format).',
      ...empty,
    };
  }
  if (records.length === 0) {
    return { ok: false, error: "No data rows found.", ...empty };
  }
  if (records.length > 2000) {
    return { ok: false, error: "Limit imports to 2000 rows at a time.", ...empty };
  }

  const tiers = await prisma.tier.findMany({ where: { tenantId } });
  const tierByColumn = new Map(tiers.map((t) => [normalizeTierColumn(t.name), t]));
  const unknownTierColumns = headers.filter(
    (h) => h.startsWith("tier_price_") && !tierByColumn.has(h),
  );
  if (unknownTierColumns.length > 0) {
    return {
      ok: false,
      error: `Unknown tier column(s): ${unknownTierColumns.join(", ")}. Configured tiers: ${
        tiers.map((t) => normalizeTierColumn(t.name)).join(", ") || "none"
      }.`,
      ...empty,
    };
  }

  // Family-level attributes are applied when a family first appears in the
  // file; later rows for the same family only attach their SKU.
  const familyIdBySlug = new Map<string, string>();
  const rows: ImportRowResult[] = [];
  let created = 0;
  let updated = 0;

  for (const record of records) {
    const v = record.values;
    const skuCode = v.sku_code?.toUpperCase() ?? "";
    try {
      if (!skuCode) throw new Error("sku_code is required.");

      // ── Family ────────────────────────────────────────────────────────────
      let familyId: string | null = null;
      const familySlug =
        v.family_slug?.trim() || (v.family_name ? slugify(v.family_name) : "");
      if (familySlug) {
        const seen = familyIdBySlug.get(familySlug);
        if (seen) {
          familyId = seen;
        } else {
          const existing = await prisma.productFamily.findUnique({
            where: { tenantId_slug: { tenantId, slug: familySlug } },
          });
          if (existing) {
            familyId = existing.id;
            const familyUpdate: {
              name?: string;
              description?: string;
              status?: ProductStatus;
            } = {};
            if (v.family_name) familyUpdate.name = v.family_name;
            if (v.family_description) familyUpdate.description = v.family_description;
            if (v.family_status) {
              familyUpdate.status = parseStatus(v.family_status, "family_status");
            }
            if (Object.keys(familyUpdate).length > 0) {
              await updateFamily(tenantId, existing.id, familyUpdate, actorUserId);
            }
          } else {
            if (!v.family_name) {
              throw new Error(
                `Family "${familySlug}" does not exist — provide family_name to create it.`,
              );
            }
            if (v.family_status) parseStatus(v.family_status, "family_status");
            const family = await createFamily(
              tenantId,
              {
                name: v.family_name,
                slug: familySlug,
                description: v.family_description || undefined,
              },
              actorUserId,
            );
            familyId = family.id;
            if (v.family_status && v.family_status.toUpperCase() !== "ACTIVE") {
              await updateFamily(
                tenantId,
                family.id,
                { status: parseStatus(v.family_status, "family_status") },
                actorUserId,
              );
            }
          }
          if (v.family_sort_order) {
            await prisma.productFamily.update({
              where: { id: familyId },
              data: {
                sortOrder: parseIntStrict(v.family_sort_order, "family_sort_order"),
              },
            });
          }
          if (v.tags) await setFamilyTags(tenantId, familyId, splitList(v.tags), actorUserId);
          if (v.synonyms) {
            await setFamilySynonyms(tenantId, familyId, splitList(v.synonyms), actorUserId);
          }
          if (v.ingredients) {
            await setFamilyIngredients(tenantId, familyId, splitList(v.ingredients), actorUserId);
          }
          if (v.family_image_urls) {
            const existingImages = await prisma.productImage.findMany({
              where: { tenantId, familyId, skuId: null },
              select: { url: true },
            });
            const have = new Set(existingImages.map((i) => i.url));
            for (const url of splitList(v.family_image_urls)) {
              if (!have.has(url)) {
                await addImage(tenantId, { url, familyId }, actorUserId);
              }
            }
          }
          familyIdBySlug.set(familySlug, familyId);
        }
      }

      // ── SKU ───────────────────────────────────────────────────────────────
      const existingSku = await prisma.productSKU.findUnique({
        where: { tenantId_skuCode: { tenantId, skuCode } },
      });
      const skuFields = {
        variantLabel: v.variant_label || undefined,
        strength: v.strength || undefined,
        vialSize: v.vial_size || undefined,
        status: v.sku_status ? parseStatus(v.sku_status, "sku_status") : undefined,
        minQuantity: v.min_quantity
          ? Math.max(1, parseIntStrict(v.min_quantity, "min_quantity"))
          : undefined,
        quantityOnHand: v.quantity_on_hand
          ? parseIntStrict(v.quantity_on_hand, "quantity_on_hand")
          : undefined,
        trackInventory: v.track_inventory
          ? parseBool(v.track_inventory, "track_inventory")
          : undefined,
        sortOrder: v.sku_sort_order
          ? parseIntStrict(v.sku_sort_order, "sku_sort_order")
          : undefined,
      };

      let skuId: string;
      let action: "created" | "updated";
      if (existingSku) {
        await updateSku(
          tenantId,
          existingSku.id,
          {
            ...skuFields,
            name: v.sku_name || undefined,
            basePrice: v.base_price || undefined,
          },
          actorUserId,
        );
        if (familyId && existingSku.familyId !== familyId) {
          await prisma.productSKU.update({
            where: { id: existingSku.id },
            data: { familyId },
          });
        }
        skuId = existingSku.id;
        action = "updated";
      } else {
        if (!v.sku_name) throw new Error("sku_name is required for new SKUs.");
        if (!v.base_price) throw new Error("base_price is required for new SKUs.");
        const sku = await createSku(
          tenantId,
          {
            ...skuFields,
            familyId,
            name: v.sku_name,
            skuCode,
            basePrice: v.base_price,
          },
          actorUserId,
        );
        skuId = sku.id;
        action = "created";
      }

      if (v.sku_image_urls) {
        const existingImages = await prisma.productImage.findMany({
          where: { tenantId, skuId },
          select: { url: true },
        });
        const have = new Set(existingImages.map((i) => i.url));
        for (const url of splitList(v.sku_image_urls)) {
          if (!have.has(url)) await addImage(tenantId, { url, skuId }, actorUserId);
        }
      }

      // ── Tier prices ───────────────────────────────────────────────────────
      const tierNotes: string[] = [];
      for (const [column, tier] of tierByColumn) {
        const value = v[column];
        if (value) {
          await setTierPrice(tenantId, tier.id, skuId, value, actorUserId);
          tierNotes.push(`${tier.name} $${Number(value).toFixed(2)}`);
        }
      }

      if (action === "created") created += 1;
      else updated += 1;
      rows.push({
        line: record.line,
        skuCode,
        ok: true,
        action,
        detail: [
          familySlug ? `family ${familySlug}` : "no family",
          ...(tierNotes.length ? [`tier prices: ${tierNotes.join(", ")}`] : []),
        ].join(" · "),
      });
    } catch (error) {
      rows.push({
        line: record.line,
        skuCode,
        ok: false,
        action: "error",
        detail: error instanceof Error ? error.message : "Failed.",
      });
    }
  }

  await audit({
    tenantId,
    actorUserId,
    action: "catalog.imported",
    entityType: "ProductSKU",
    entityId: "bulk",
    metadata: { created, updated, failed: rows.length - created - updated },
  });

  return {
    ok: true,
    created,
    updated,
    failed: rows.filter((row) => !row.ok).length,
    rows,
  };
}
