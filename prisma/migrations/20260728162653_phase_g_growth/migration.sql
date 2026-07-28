-- CreateEnum
CREATE TYPE "RepApprovalMode" AS ENUM ('AUTOMATIC', 'MANUAL');

-- CreateEnum
CREATE TYPE "LoyaltyEntryType" AS ENUM ('EARN', 'REDEEM', 'REVERSAL', 'EXPIRY');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('OPEN', 'ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaxCertStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "customer_organizations" ADD COLUMN     "repOrderApproval" "RepApprovalMode" NOT NULL DEFAULT 'AUTOMATIC';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "loyaltyDiscount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "loyaltyPointsRedeemed" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "repEntered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "salesRepId" TEXT;

-- CreateTable
CREATE TABLE "loyalty_configs" (
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "pointsPerDollar" DECIMAL(8,2) NOT NULL DEFAULT 1,
    "redemptionRate" DECIMAL(8,4) NOT NULL DEFAULT 0.01,

    CONSTRAINT "loyalty_configs_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "loyalty_ledger" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "type" "LoyaltyEntryType" NOT NULL,
    "points" DECIMAL(12,2) NOT NULL,
    "remaining" DECIMAL(12,2),
    "expiresAt" TIMESTAMP(3),
    "orderId" TEXT,
    "consumption" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_accelerators" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "multiplier" DECIMAL(6,2) NOT NULL,
    "skuId" TEXT,
    "familyId" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_accelerators_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complementary_products" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "recommendedFamilyId" TEXT NOT NULL,

    CONSTRAINT "complementary_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "message" TEXT,
    "status" "QuoteStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_exemption_certificates" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerOrgId" TEXT NOT NULL,
    "documentUrl" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "certificateNumber" TEXT,
    "issueDate" TIMESTAMP(3),
    "expirationDate" TIMESTAMP(3),
    "status" "TaxCertStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_exemption_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loyalty_ledger_customerOrgId_createdAt_idx" ON "loyalty_ledger"("customerOrgId", "createdAt");

-- CreateIndex
CREATE INDEX "loyalty_ledger_customerOrgId_type_expiresAt_idx" ON "loyalty_ledger"("customerOrgId", "type", "expiresAt");

-- CreateIndex
CREATE INDEX "loyalty_accelerators_tenantId_isActive_idx" ON "loyalty_accelerators"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "complementary_products_familyId_recommendedFamilyId_key" ON "complementary_products"("familyId", "recommendedFamilyId");

-- CreateIndex
CREATE INDEX "quotes_customerOrgId_status_idx" ON "quotes"("customerOrgId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "quote_items_quoteId_skuId_key" ON "quote_items"("quoteId", "skuId");

-- CreateIndex
CREATE INDEX "tax_exemption_certificates_customerOrgId_status_idx" ON "tax_exemption_certificates"("customerOrgId", "status");

-- AddForeignKey
ALTER TABLE "loyalty_configs" ADD CONSTRAINT "loyalty_configs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_ledger" ADD CONSTRAINT "loyalty_ledger_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "customer_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_accelerators" ADD CONSTRAINT "loyalty_accelerators_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_accelerators" ADD CONSTRAINT "loyalty_accelerators_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_accelerators" ADD CONSTRAINT "loyalty_accelerators_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complementary_products" ADD CONSTRAINT "complementary_products_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complementary_products" ADD CONSTRAINT "complementary_products_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complementary_products" ADD CONSTRAINT "complementary_products_recommendedFamilyId_fkey" FOREIGN KEY ("recommendedFamilyId") REFERENCES "product_families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "customer_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_exemption_certificates" ADD CONSTRAINT "tax_exemption_certificates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_exemption_certificates" ADD CONSTRAINT "tax_exemption_certificates_customerOrgId_fkey" FOREIGN KEY ("customerOrgId") REFERENCES "customer_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
