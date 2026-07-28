-- DropForeignKey
ALTER TABLE "bundle_components" DROP CONSTRAINT "bundle_components_componentSkuId_fkey";

-- AddForeignKey
ALTER TABLE "bundle_components" ADD CONSTRAINT "bundle_components_componentSkuId_fkey" FOREIGN KEY ("componentSkuId") REFERENCES "product_skus"("id") ON DELETE CASCADE ON UPDATE CASCADE;
