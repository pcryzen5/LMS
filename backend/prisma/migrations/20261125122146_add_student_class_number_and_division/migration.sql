-- AlterTable
ALTER TABLE "tenant_memberships" ADD COLUMN     "classNumber" INTEGER,
ADD COLUMN     "division" TEXT;

-- CreateIndex
CREATE INDEX "tenant_memberships_tenantId_classNumber_division_idx" ON "tenant_memberships"("tenantId", "classNumber", "division");
