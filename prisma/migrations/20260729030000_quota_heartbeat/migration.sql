-- AlterTable
ALTER TABLE "tenant_staff_memberships" ADD COLUMN     "monthlyQuota" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "system_heartbeats" (
    "key" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detail" JSONB,

    CONSTRAINT "system_heartbeats_pkey" PRIMARY KEY ("key")
);
