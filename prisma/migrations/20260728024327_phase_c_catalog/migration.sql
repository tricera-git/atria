-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('ACTIVE', 'HIDDEN', 'COMING_SOON', 'BACKORDERED', 'DISCONTINUED', 'RESTRICTED', 'OUT_OF_STOCK');

-- CreateEnum
CREATE TYPE "LotStatus" AS ENUM ('ACTIVE', 'QUARANTINED', 'CONSUMED', 'EXPIRED');

-- CreateTable
CREATE TABLE "product_families" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_skus" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "familyId" TEXT,
    "name" TEXT NOT NULL,
    "skuCode" TEXT NOT NULL,
    "variantLabel" TEXT,
    "strength" TEXT,
    "vialSize" TEXT,
    "basePrice" DECIMAL(12,2) NOT NULL,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "minQuantity" INTEGER NOT NULL DEFAULT 1,
    "isBundle" BOOLEAN NOT NULL DEFAULT false,
    "trackInventory" BOOLEAN NOT NULL DEFAULT true,
    "quantityOnHand" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bundle_components" (
    "id" TEXT NOT NULL,
    "bundleSkuId" TEXT NOT NULL,
    "componentSkuId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "bundle_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_tags" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "product_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_tag_assignments" (
    "id" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,

    CONSTRAINT "product_tag_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredients" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_ingredients" (
    "id" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,

    CONSTRAINT "product_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_synonyms" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "term" TEXT NOT NULL,

    CONSTRAINT "product_synonyms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_restrictions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "familyId" TEXT,
    "skuId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_restrictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_documents" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "familyId" TEXT,
    "skuId" TEXT,
    "lotId" TEXT,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "isCoa" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lots" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "lotNumber" TEXT NOT NULL,
    "batchNumber" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "manufacturedDate" TIMESTAMP(3),
    "expirationDate" TIMESTAMP(3),
    "status" "LotStatus" NOT NULL DEFAULT 'ACTIVE',
    "storageInstructions" TEXT,
    "manufacturerData" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_catalog_settings" (
    "tenantId" TEXT NOT NULL,
    "outOfStockPurchasable" BOOLEAN NOT NULL DEFAULT false,
    "lotFieldConfig" JSONB,

    CONSTRAINT "tenant_catalog_settings_pkey" PRIMARY KEY ("tenantId")
);

-- CreateIndex
CREATE INDEX "product_families_tenantId_status_idx" ON "product_families"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "product_families_tenantId_slug_key" ON "product_families"("tenantId", "slug");

-- CreateIndex
CREATE INDEX "product_skus_tenantId_status_idx" ON "product_skus"("tenantId", "status");

-- CreateIndex
CREATE INDEX "product_skus_familyId_idx" ON "product_skus"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "product_skus_tenantId_skuCode_key" ON "product_skus"("tenantId", "skuCode");

-- CreateIndex
CREATE UNIQUE INDEX "bundle_components_bundleSkuId_componentSkuId_key" ON "bundle_components"("bundleSkuId", "componentSkuId");

-- CreateIndex
CREATE UNIQUE INDEX "product_tags_tenantId_name_key" ON "product_tags"("tenantId", "name");

-- CreateIndex
CREATE INDEX "product_tag_assignments_familyId_idx" ON "product_tag_assignments"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "product_tag_assignments_tagId_familyId_key" ON "product_tag_assignments"("tagId", "familyId");

-- CreateIndex
CREATE UNIQUE INDEX "ingredients_tenantId_name_key" ON "ingredients"("tenantId", "name");

-- CreateIndex
CREATE INDEX "product_ingredients_familyId_idx" ON "product_ingredients"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "product_ingredients_ingredientId_familyId_key" ON "product_ingredients"("ingredientId", "familyId");

-- CreateIndex
CREATE INDEX "product_synonyms_familyId_idx" ON "product_synonyms"("familyId");

-- CreateIndex
CREATE INDEX "product_synonyms_tenantId_idx" ON "product_synonyms"("tenantId");

-- CreateIndex
CREATE INDEX "product_restrictions_customerOrgId_idx" ON "product_restrictions"("customerOrgId");

-- CreateIndex
CREATE INDEX "product_restrictions_skuId_idx" ON "product_restrictions"("skuId");

-- CreateIndex
CREATE INDEX "product_restrictions_familyId_idx" ON "product_restrictions"("familyId");

-- CreateIndex
CREATE INDEX "product_documents_familyId_idx" ON "product_documents"("familyId");

-- CreateIndex
CREATE INDEX "product_documents_skuId_idx" ON "product_documents"("skuId");

-- CreateIndex
CREATE INDEX "product_documents_lotId_idx" ON "product_documents"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "lots_tenantId_skuId_lotNumber_key" ON "lots"("tenantId", "skuId", "lotNumber");

-- AddForeignKey
ALTER TABLE "product_families" ADD CONSTRAINT "product_families_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_skus" ADD CONSTRAINT "product_skus_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_skus" ADD CONSTRAINT "product_skus_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bundle_components" ADD CONSTRAINT "bundle_components_bundleSkuId_fkey" FOREIGN KEY ("bundleSkuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bundle_components" ADD CONSTRAINT "bundle_components_componentSkuId_fkey" FOREIGN KEY ("componentSkuId") REFERENCES "product_skus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tags" ADD CONSTRAINT "product_tags_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tag_assignments" ADD CONSTRAINT "product_tag_assignments_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "product_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_tag_assignments" ADD CONSTRAINT "product_tag_assignments_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredients" ADD CONSTRAINT "product_ingredients_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_ingredients" ADD CONSTRAINT "product_ingredients_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_synonyms" ADD CONSTRAINT "product_synonyms_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_synonyms" ADD CONSTRAINT "product_synonyms_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_restrictions" ADD CONSTRAINT "product_restrictions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_restrictions" ADD CONSTRAINT "product_restrictions_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "customer_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_restrictions" ADD CONSTRAINT "product_restrictions_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_restrictions" ADD CONSTRAINT "product_restrictions_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_documents" ADD CONSTRAINT "product_documents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_documents" ADD CONSTRAINT "product_documents_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_documents" ADD CONSTRAINT "product_documents_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_documents" ADD CONSTRAINT "product_documents_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_catalog_settings" ADD CONSTRAINT "tenant_catalog_settings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Trigram search support (codex §19)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
