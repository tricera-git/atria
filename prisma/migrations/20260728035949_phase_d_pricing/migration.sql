-- CreateEnum
CREATE TYPE "SpendBasis" AS ENUM ('LIFETIME', 'TRAILING_MONTHS');

-- CreateEnum
CREATE TYPE "TierMode" AS ENUM ('AUTOMATIC', 'MANUAL_OVERRIDE');

-- CreateEnum
CREATE TYPE "QuantityScope" AS ENUM ('SAME_SKU', 'SELECTED_SKUS', 'FAMILY', 'SELECTED_FAMILIES');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "PromoBenefit" AS ENUM ('PERCENT', 'FIXED', 'FREE_SHIPPING');

-- CreateEnum
CREATE TYPE "ScheduleScope" AS ENUM ('STANDARD_SKU', 'TIER_BULK');

-- CreateEnum
CREATE TYPE "AdjustKind" AS ENUM ('SET', 'PERCENT');

-- AlterTable
ALTER TABLE "customer_organizations" ADD COLUMN     "tierId" TEXT,
ADD COLUMN     "tierMode" "TierMode" NOT NULL DEFAULT 'AUTOMATIC';

-- CreateTable
CREATE TABLE "tiers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "minSpend" DECIMAL(12,2),
    "spendBasis" "SpendBasis" NOT NULL DEFAULT 'LIFETIME',
    "trailingMonths" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tier_prices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "tier_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_price_overrides" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_price_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quantity_rules" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "QuantityScope" NOT NULL,
    "threshold" INTEGER NOT NULL,
    "discountType" "DiscountType" NOT NULL,
    "discountValue" DECIMAL(12,2) NOT NULL,
    "stackable" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "eligibleTierIds" TEXT[],
    "excludedOrgIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quantity_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quantity_rule_skus" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,

    CONSTRAINT "quantity_rule_skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quantity_rule_families" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,

    CONSTRAINT "quantity_rule_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "benefit" "PromoBenefit" NOT NULL,
    "value" DECIMAL(12,2),
    "minQuantity" INTEGER,
    "minSubtotal" DECIMAL(12,2),
    "stackable" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "eligibleTierIds" TEXT[],
    "excludedTierIds" TEXT[],
    "eligibleOrgIds" TEXT[],
    "excludedOrgIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_skus" (
    "id" TEXT NOT NULL,
    "promotionId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,

    CONSTRAINT "promotion_skus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_families" (
    "id" TEXT NOT NULL,
    "promotionId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,

    CONSTRAINT "promotion_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_price_changes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" "ScheduleScope" NOT NULL,
    "skuId" TEXT,
    "tierId" TEXT,
    "adjust" "AdjustKind" NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheduled_price_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tiers_tenantId_name_key" ON "tiers"("tenantId", "name");

-- CreateIndex
CREATE INDEX "tier_prices_skuId_idx" ON "tier_prices"("skuId");

-- CreateIndex
CREATE UNIQUE INDEX "tier_prices_tierId_skuId_key" ON "tier_prices"("tierId", "skuId");

-- CreateIndex
CREATE INDEX "customer_price_overrides_skuId_idx" ON "customer_price_overrides"("skuId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_price_overrides_customerOrgId_skuId_key" ON "customer_price_overrides"("customerOrgId", "skuId");

-- CreateIndex
CREATE INDEX "quantity_rules_tenantId_isActive_idx" ON "quantity_rules"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "quantity_rule_skus_ruleId_skuId_key" ON "quantity_rule_skus"("ruleId", "skuId");

-- CreateIndex
CREATE UNIQUE INDEX "quantity_rule_families_ruleId_familyId_key" ON "quantity_rule_families"("ruleId", "familyId");

-- CreateIndex
CREATE INDEX "promotions_tenantId_isActive_idx" ON "promotions"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_skus_promotionId_skuId_key" ON "promotion_skus"("promotionId", "skuId");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_families_promotionId_familyId_key" ON "promotion_families"("promotionId", "familyId");

-- CreateIndex
CREATE INDEX "scheduled_price_changes_tenantId_appliedAt_effectiveAt_idx" ON "scheduled_price_changes"("tenantId", "appliedAt", "effectiveAt");

-- AddForeignKey
ALTER TABLE "customer_organizations" ADD CONSTRAINT "customer_organizations_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tier_prices" ADD CONSTRAINT "tier_prices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tier_prices" ADD CONSTRAINT "tier_prices_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "tiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tier_prices" ADD CONSTRAINT "tier_prices_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price_overrides" ADD CONSTRAINT "customer_price_overrides_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price_overrides" ADD CONSTRAINT "customer_price_overrides_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "customer_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_price_overrides" ADD CONSTRAINT "customer_price_overrides_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_rules" ADD CONSTRAINT "quantity_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_rule_skus" ADD CONSTRAINT "quantity_rule_skus_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "quantity_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_rule_skus" ADD CONSTRAINT "quantity_rule_skus_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_rule_families" ADD CONSTRAINT "quantity_rule_families_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "quantity_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_rule_families" ADD CONSTRAINT "quantity_rule_families_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_skus" ADD CONSTRAINT "promotion_skus_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_skus" ADD CONSTRAINT "promotion_skus_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_families" ADD CONSTRAINT "promotion_families_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_families" ADD CONSTRAINT "promotion_families_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_price_changes" ADD CONSTRAINT "scheduled_price_changes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_price_changes" ADD CONSTRAINT "scheduled_price_changes_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
