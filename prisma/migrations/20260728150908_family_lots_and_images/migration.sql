-- Lots move to the product-family level (variants share lot numbers; the
-- lot's COA covers all variants). skuId becomes an optional variant scope.

ALTER TABLE "lots" ADD COLUMN "familyId" TEXT;

-- Backfill from the owning SKU's family
UPDATE "lots" SET "familyId" = ps."familyId"
FROM "product_skus" ps WHERE ps."id" = "lots"."skuId";

-- Lots whose SKU has no family cannot be represented in the new model
DELETE FROM "lots" WHERE "familyId" IS NULL;

ALTER TABLE "lots" ALTER COLUMN "familyId" SET NOT NULL;
ALTER TABLE "lots" ALTER COLUMN "skuId" DROP NOT NULL;

ALTER TABLE "lots" DROP CONSTRAINT "lots_skuId_fkey";
ALTER TABLE "lots" ADD CONSTRAINT "lots_skuId_fkey"
  FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "lots" ADD CONSTRAINT "lots_familyId_fkey"
  FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX "lots_tenantId_skuId_lotNumber_key";
CREATE UNIQUE INDEX "lots_tenantId_familyId_lotNumber_key"
  ON "lots"("tenantId", "familyId", "lotNumber");

-- Product imagery: multiple images per family and per variant
CREATE TABLE "product_images" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "familyId" TEXT,
  "skuId" TEXT,
  "url" TEXT NOT NULL,
  "altText" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "product_images_familyId_idx" ON "product_images"("familyId");
CREATE INDEX "product_images_skuId_idx" ON "product_images"("skuId");

ALTER TABLE "product_images" ADD CONSTRAINT "product_images_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_familyId_fkey"
  FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_skuId_fkey"
  FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
