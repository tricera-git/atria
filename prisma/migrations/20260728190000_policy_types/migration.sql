-- Generalize terms versioning to four policy types sharing one model.
CREATE TYPE "PolicyType" AS ENUM ('TERMS', 'SHIPPING', 'REFUND', 'PRIVACY');

ALTER TABLE "terms_versions" ADD COLUMN "type" "PolicyType" NOT NULL DEFAULT 'TERMS';

DROP INDEX "terms_versions_tenantId_version_key";
CREATE UNIQUE INDEX "terms_versions_tenantId_type_version_key" ON "terms_versions"("tenantId", "type", "version");
