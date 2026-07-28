import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";

// Weighted, typo-tolerant catalog search (codex §19).
//
// This module is the search abstraction: callers depend only on
// `searchCatalog()`'s interface, so the Postgres pg_trgm implementation can be
// swapped for Meilisearch/Typesense later without touching callers.
//
// Scoring (weights per §19, tunable):
//   exact product/family name  100
//   name relevance              90 × (prefix → 1.0, else trigram similarity)
//   tag relevance               80 × (exact → 1.0, else similarity)
//   ingredient relevance        70 × similarity
//   exact SKU code              65
//   synonym/alias               60 × (exact → 1.0, else similarity)
//   description                 20 × similarity
// Ties in relevance sort by price descending.
//
// All comparisons use catalog_norm(): lowercased, non-alphanumerics stripped —
// so BPC157 ≡ BPC-157 ≡ "BPC 157".

export interface SearchResult {
  skuId: string;
  name: string;
  skuCode: string;
  variantLabel: string | null;
  basePrice: string;
  status: string;
  isBundle: boolean;
  minQuantity: number;
  quantityOnHand: number;
  trackInventory: boolean;
  familyName: string | null;
  familySlug: string | null;
  score: number;
}

const MIN_SCORE = 20;

export async function searchCatalog(input: {
  tenantId: string;
  customerOrgId: string;
  query: string;
  limit?: number;
}): Promise<SearchResult[]> {
  const raw = input.query.trim();
  if (raw.length < 2) return [];
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 25);

  const rows = await prisma.$queryRaw<
    {
      skuId: string;
      name: string;
      skuCode: string;
      variantLabel: string | null;
      basePrice: string;
      status: string;
      isBundle: boolean;
      minQuantity: number;
      quantityOnHand: number;
      trackInventory: boolean;
      familyName: string | null;
      familySlug: string | null;
      score: number;
    }[]
  >(Prisma.sql`
    WITH q AS (SELECT catalog_norm(${raw}) AS norm, lower(${raw}) AS raw)
    SELECT
      s.id            AS "skuId",
      s.name          AS "name",
      s."skuCode"     AS "skuCode",
      s."variantLabel" AS "variantLabel",
      s."basePrice"::text AS "basePrice",
      s.status::text  AS "status",
      s."isBundle"    AS "isBundle",
      s."minQuantity" AS "minQuantity",
      s."quantityOnHand" AS "quantityOnHand",
      s."trackInventory" AS "trackInventory",
      f.name          AS "familyName",
      f.slug          AS "familySlug",
      GREATEST(
        -- exact product or family name
        CASE WHEN catalog_norm(s.name) = q.norm
              OR (f.name IS NOT NULL AND catalog_norm(f.name) = q.norm)
             THEN 100 ELSE 0 END,
        -- product-name relevance (prefix counts as full match)
        CASE WHEN catalog_norm(s.name) LIKE q.norm || '%'
              OR (f.name IS NOT NULL AND catalog_norm(f.name) LIKE q.norm || '%')
             THEN 90
             ELSE 90 * GREATEST(
               similarity(catalog_norm(s.name), q.norm),
               COALESCE(similarity(catalog_norm(f.name), q.norm), 0)
             ) END,
        -- tag relevance
        COALESCE((
          SELECT MAX(CASE WHEN catalog_norm(t.name) = q.norm THEN 80
                          ELSE 80 * similarity(catalog_norm(t.name), q.norm) END)
          FROM product_tag_assignments ta
          JOIN product_tags t ON t.id = ta."tagId"
          WHERE ta."familyId" = s."familyId"
        ), 0),
        -- ingredient relevance
        COALESCE((
          SELECT MAX(70 * similarity(catalog_norm(i.name), q.norm))
          FROM product_ingredients pi
          JOIN ingredients i ON i.id = pi."ingredientId"
          WHERE pi."familyId" = s."familyId"
        ), 0),
        -- exact SKU code
        CASE WHEN catalog_norm(s."skuCode") = q.norm THEN 65 ELSE 0 END,
        -- synonym/alias relevance
        COALESCE((
          SELECT MAX(CASE WHEN catalog_norm(sy.term) = q.norm THEN 60
                          WHEN catalog_norm(sy.term) LIKE q.norm || '%' THEN 55
                          ELSE 60 * similarity(catalog_norm(sy.term), q.norm) END)
          FROM product_synonyms sy
          WHERE sy."familyId" = s."familyId"
        ), 0),
        -- description, lowest priority
        CASE WHEN f.description IS NOT NULL
             THEN 20 * similarity(lower(f.description), q.raw) ELSE 0 END
      ) AS "score"
    FROM product_skus s
    LEFT JOIN product_families f ON f.id = s."familyId", q
    WHERE s."tenantId" = ${input.tenantId}
      AND s.status NOT IN ('HIDDEN', 'DISCONTINUED')
      AND NOT EXISTS (
        SELECT 1 FROM product_restrictions r
        WHERE r."skuId" = s.id AND r."customerOrgId" = ${input.customerOrgId}
      )
      AND (
        s."familyId" IS NULL
        OR (
          f.status NOT IN ('HIDDEN', 'DISCONTINUED')
          AND NOT EXISTS (
            SELECT 1 FROM product_restrictions r
            WHERE r."familyId" = f.id AND r."customerOrgId" = ${input.customerOrgId}
          )
        )
      )
    ORDER BY "score" DESC, s."basePrice" DESC, s.name ASC
    LIMIT ${limit}
  `);

  return rows
    .filter((row) => Number(row.score) >= MIN_SCORE)
    .map((row) => ({ ...row, score: Number(row.score) }));
}
