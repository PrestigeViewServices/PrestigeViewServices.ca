-- CRM Phase 1: clients and properties.
-- Additive only: new nullable or defaulted columns and new tables. Nothing is
-- dropped, renamed or retyped.

-- AlterTable
ALTER TABLE "ActivityLog" ADD COLUMN     "actorKind" TEXT,
ADD COLUMN     "actorName" TEXT,
ADD COLUMN     "summary" TEXT;

-- AlterTable
ALTER TABLE "AdminCredential" ADD COLUMN     "name" TEXT,
ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'owner';

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "billingCity" TEXT,
ADD COLUMN     "billingPostalCode" TEXT,
ADD COLUMN     "billingRegion" TEXT,
ADD COLUMN     "billingStreet" TEXT,
ADD COLUMN     "billingStreet2" TEXT,
ADD COLUMN     "companyName" TEXT,
ADD COLUMN     "contactPref" TEXT,
ADD COLUMN     "emailMarketingOk" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "jobberClientId" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'residential',
ADD COLUMN     "leadSource" TEXT,
ADD COLUMN     "smsConsent" TEXT NOT NULL DEFAULT 'unknown',
ADD COLUMN     "smsConsentAt" TIMESTAMP(3),
ADD COLUMN     "smsConsentSource" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "accessNotes" TEXT,
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "country" TEXT NOT NULL DEFAULT 'CA',
ADD COLUMN     "gateCode" TEXT,
ADD COLUMN     "geocodeSource" TEXT,
ADD COLUMN     "jobberPropertyId" TEXT,
ADD COLUMN     "petNotes" TEXT,
ADD COLUMN     "street2" TEXT;

-- CreateTable
CREATE TABLE "CrmContact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT,
    "role" TEXT,
    "isBilling" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmContactMethod" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "contactId" TEXT,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "label" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "smsOk" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmContactMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmNote" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "body" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "authorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmAttachment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "noteId" TEXT,
    "url" TEXT NOT NULL,
    "publicId" TEXT,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT,
    "bytes" INTEGER,
    "uploadedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSavedView" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmSavedView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "JobberRecord" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "jobberId" TEXT NOT NULL,
    "clientJobberId" TEXT,
    "data" JSONB NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobberRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSyncRun" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "startedBy" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "counts" JSONB,
    "warnings" JSONB,
    "error" TEXT,

    CONSTRAINT "CrmSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrmContact_customerId_idx" ON "CrmContact"("customerId");

-- CreateIndex
CREATE INDEX "CrmContactMethod_customerId_idx" ON "CrmContactMethod"("customerId");

-- CreateIndex
CREATE INDEX "CrmContactMethod_kind_normalized_idx" ON "CrmContactMethod"("kind", "normalized");

-- CreateIndex
CREATE INDEX "CrmNote_customerId_createdAt_idx" ON "CrmNote"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CrmAttachment_customerId_createdAt_idx" ON "CrmAttachment"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CrmSavedView_scope_name_idx" ON "CrmSavedView"("scope", "name");

-- CreateIndex
CREATE INDEX "JobberRecord_kind_clientJobberId_idx" ON "JobberRecord"("kind", "clientJobberId");

-- CreateIndex
CREATE UNIQUE INDEX "JobberRecord_kind_jobberId_key" ON "JobberRecord"("kind", "jobberId");

-- CreateIndex
CREATE INDEX "CrmSyncRun_source_startedAt_idx" ON "CrmSyncRun"("source", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_jobberClientId_key" ON "Customer"("jobberClientId");

-- CreateIndex
CREATE INDEX "Customer_status_idx" ON "Customer"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Property_jobberPropertyId_key" ON "Property"("jobberPropertyId");

-- AddForeignKey
ALTER TABLE "CrmContact" ADD CONSTRAINT "CrmContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmContactMethod" ADD CONSTRAINT "CrmContactMethod_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmContactMethod" ADD CONSTRAINT "CrmContactMethod_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CrmContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmNote" ADD CONSTRAINT "CrmNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmNote" ADD CONSTRAINT "CrmNote_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmAttachment" ADD CONSTRAINT "CrmAttachment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmAttachment" ADD CONSTRAINT "CrmAttachment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmAttachment" ADD CONSTRAINT "CrmAttachment_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "CrmNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

