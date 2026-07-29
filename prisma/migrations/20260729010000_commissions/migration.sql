-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING_REVIEW', 'READY', 'ON_HOLD', 'PAID');

-- AlterTable
ALTER TABLE "tenant_staff_memberships" ADD COLUMN     "commissionRatePct" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "defaultCommissionRatePct" DECIMAL(5,2) NOT NULL DEFAULT 5.00;

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "agentUserId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderTotal" DECIMAL(12,2) NOT NULL,
    "ratePct" DECIMAL(5,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'READY',
    "note" TEXT,
    "batchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_payout_batches" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "entryCount" INTEGER NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "commission_payout_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_orderId_key" ON "commission_entries"("orderId");

-- CreateIndex
CREATE INDEX "commission_entries_tenantId_status_idx" ON "commission_entries"("tenantId", "status");

-- CreateIndex
CREATE INDEX "commission_entries_agentUserId_idx" ON "commission_entries"("agentUserId");

-- CreateIndex
CREATE INDEX "commission_payout_batches_tenantId_processedAt_idx" ON "commission_payout_batches"("tenantId", "processedAt");

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "commission_payout_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payout_batches" ADD CONSTRAINT "commission_payout_batches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
