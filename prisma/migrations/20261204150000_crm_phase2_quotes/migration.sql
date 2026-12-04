-- CRM phase 2: requests, catalog, quotes, message outbox, and the job a quote converts into.
-- Additive only: new tables, two new nullable/defaulted columns on CrmAttachment. Nothing is dropped or renamed.

-- AlterTable
ALTER TABLE "CrmAttachment" ADD COLUMN     "clientVisible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "quoteId" TEXT;

-- CreateTable
CREATE TABLE "CrmRequest" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "services" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'new',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "assignedEmail" TEXT,
    "assignedName" TEXT,
    "assessmentAt" TIMESTAMP(3),
    "jobberRequestId" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmCatalogItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "unitPriceCents" INTEGER NOT NULL DEFAULT 0,
    "unitCostCents" INTEGER NOT NULL DEFAULT 0,
    "unit" TEXT,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "jobberProductId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmCatalogItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmQuote" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "requestId" TEXT,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "message" TEXT,
    "internalNotes" TEXT,
    "terms" TEXT,
    "discountKind" TEXT NOT NULL DEFAULT 'none',
    "discountValue" INTEGER NOT NULL DEFAULT 0,
    "depositKind" TEXT NOT NULL DEFAULT 'none',
    "depositValue" INTEGER NOT NULL DEFAULT 0,
    "selectedPackage" TEXT,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "depositCents" INTEGER NOT NULL DEFAULT 0,
    "linkVersion" INTEGER NOT NULL DEFAULT 1,
    "validUntil" TEXT,
    "sentAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "changesRequestedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "approvedName" TEXT,
    "approvedVia" TEXT,
    "approvedIp" TEXT,
    "signatureData" TEXT,
    "changeRequest" TEXT,
    "followUpsOn" BOOLEAN NOT NULL DEFAULT true,
    "followUpCount" INTEGER NOT NULL DEFAULT 0,
    "lastFollowUpAt" TIMESTAMP(3),
    "jobberQuoteId" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmQuoteLine" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "catalogItemId" TEXT,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "qtyHundredths" INTEGER NOT NULL DEFAULT 100,
    "unitPriceCents" INTEGER NOT NULL DEFAULT 0,
    "unitCostCents" INTEGER NOT NULL DEFAULT 0,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "kind" TEXT NOT NULL DEFAULT 'item',
    "packageKey" TEXT,
    "selected" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CrmQuoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmOutbox" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "customerId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "mode" TEXT,
    "deliveredTo" TEXT,
    "detail" TEXT,
    "providerId" TEXT,
    "sendAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmJob" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "quoteId" TEXT,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmJobLine" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "qtyHundredths" INTEGER NOT NULL DEFAULT 100,
    "unitPriceCents" INTEGER NOT NULL DEFAULT 0,
    "unitCostCents" INTEGER NOT NULL DEFAULT 0,
    "taxable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CrmJobLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmRequest_number_key" ON "CrmRequest"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CrmRequest_jobberRequestId_key" ON "CrmRequest"("jobberRequestId");

-- CreateIndex
CREATE INDEX "CrmRequest_status_createdAt_idx" ON "CrmRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CrmRequest_customerId_idx" ON "CrmRequest"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmCatalogItem_jobberProductId_key" ON "CrmCatalogItem"("jobberProductId");

-- CreateIndex
CREATE INDEX "CrmCatalogItem_active_category_sort_idx" ON "CrmCatalogItem"("active", "category", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "CrmQuote_number_key" ON "CrmQuote"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CrmQuote_jobberQuoteId_key" ON "CrmQuote"("jobberQuoteId");

-- CreateIndex
CREATE INDEX "CrmQuote_status_createdAt_idx" ON "CrmQuote"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CrmQuote_customerId_idx" ON "CrmQuote"("customerId");

-- CreateIndex
CREATE INDEX "CrmQuote_requestId_idx" ON "CrmQuote"("requestId");

-- CreateIndex
CREATE INDEX "CrmQuoteLine_quoteId_sort_idx" ON "CrmQuoteLine"("quoteId", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "CrmOutbox_dedupeKey_key" ON "CrmOutbox"("dedupeKey");

-- CreateIndex
CREATE INDEX "CrmOutbox_status_sendAfter_idx" ON "CrmOutbox"("status", "sendAfter");

-- CreateIndex
CREATE INDEX "CrmOutbox_entityType_entityId_idx" ON "CrmOutbox"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "CrmOutbox_customerId_createdAt_idx" ON "CrmOutbox"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmJob_number_key" ON "CrmJob"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CrmJob_quoteId_key" ON "CrmJob"("quoteId");

-- CreateIndex
CREATE INDEX "CrmJob_status_createdAt_idx" ON "CrmJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CrmJob_customerId_idx" ON "CrmJob"("customerId");

-- CreateIndex
CREATE INDEX "CrmJobLine_jobId_sort_idx" ON "CrmJobLine"("jobId", "sort");

-- CreateIndex
CREATE INDEX "CrmAttachment_quoteId_idx" ON "CrmAttachment"("quoteId");

-- AddForeignKey
ALTER TABLE "CrmAttachment" ADD CONSTRAINT "CrmAttachment_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CrmQuote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmRequest" ADD CONSTRAINT "CrmRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmRequest" ADD CONSTRAINT "CrmRequest_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuote" ADD CONSTRAINT "CrmQuote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuote" ADD CONSTRAINT "CrmQuote_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuote" ADD CONSTRAINT "CrmQuote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CrmRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuoteLine" ADD CONSTRAINT "CrmQuoteLine_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CrmQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmQuoteLine" ADD CONSTRAINT "CrmQuoteLine_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "CrmCatalogItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "CrmQuote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmJobLine" ADD CONSTRAINT "CrmJobLine_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CrmJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

