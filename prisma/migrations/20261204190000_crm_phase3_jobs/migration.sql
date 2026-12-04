-- CRM Phase 3: jobs, visits, time on site and the hand-off to the crew game plan.
-- Additive only: new tables, and new nullable or defaulted columns on
-- "CrmJob" and "GamePlanStop". Nothing is dropped or rewritten.

-- AlterTable
ALTER TABLE "CrmJob" ADD COLUMN     "billing" TEXT NOT NULL DEFAULT 'per_visit',
ADD COLUMN     "checklist" JSONB,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "crewId" TEXT,
ADD COLUMN     "division" TEXT NOT NULL DEFAULT 'other',
ADD COLUMN     "durationMin" INTEGER,
ADD COLUMN     "endDate" TEXT,
ADD COLUMN     "generatedThrough" TEXT,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "intervalDays" INTEGER,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'one_off',
ADD COLUMN     "repeat" TEXT,
ADD COLUMN     "startDate" TEXT,
ADD COLUMN     "windowEnd" TEXT,
ADD COLUMN     "windowStart" TEXT;

-- AlterTable
ALTER TABLE "GamePlanStop" ADD COLUMN     "checklist" JSONB,
ADD COLUMN     "crmVisitId" TEXT,
ADD COLUMN     "onMyWayAt" TIMESTAMP(3),
ADD COLUMN     "startedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CrmVisit" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "date" TEXT,
    "windowStart" TEXT,
    "windowEnd" TEXT,
    "crewId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "checklist" JSONB,
    "durationMin" INTEGER,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "occurrenceKey" TEXT,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "edited" BOOLEAN NOT NULL DEFAULT false,
    "onMyWayAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedByName" TEXT,
    "crewNote" TEXT,
    "officeNote" TEXT,
    "photoUrls" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmVisitLine" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "qtyHundredths" INTEGER NOT NULL DEFAULT 100,
    "unitPriceCents" INTEGER NOT NULL DEFAULT 0,
    "unitCostCents" INTEGER NOT NULL DEFAULT 0,
    "taxable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CrmVisitLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmTimeEntry" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "people" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT NOT NULL DEFAULT 'crew',
    "byName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmTimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmVisit_occurrenceKey_key" ON "CrmVisit"("occurrenceKey");

-- CreateIndex
CREATE INDEX "CrmVisit_date_crewId_sortOrder_idx" ON "CrmVisit"("date", "crewId", "sortOrder");

-- CreateIndex
CREATE INDEX "CrmVisit_jobId_date_idx" ON "CrmVisit"("jobId", "date");

-- CreateIndex
CREATE INDEX "CrmVisit_customerId_idx" ON "CrmVisit"("customerId");

-- CreateIndex
CREATE INDEX "CrmVisit_status_date_idx" ON "CrmVisit"("status", "date");

-- CreateIndex
CREATE INDEX "CrmVisitLine_visitId_sort_idx" ON "CrmVisitLine"("visitId", "sort");

-- CreateIndex
CREATE INDEX "CrmTimeEntry_visitId_idx" ON "CrmTimeEntry"("visitId");

-- CreateIndex
CREATE INDEX "CrmJob_kind_status_idx" ON "CrmJob"("kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GamePlanStop_crmVisitId_key" ON "GamePlanStop"("crmVisitId");

-- AddForeignKey
ALTER TABLE "GamePlanStop" ADD CONSTRAINT "GamePlanStop_crmVisitId_fkey" FOREIGN KEY ("crmVisitId") REFERENCES "CrmVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmJob" ADD CONSTRAINT "CrmJob_crewId_fkey" FOREIGN KEY ("crewId") REFERENCES "Crew"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmVisit" ADD CONSTRAINT "CrmVisit_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CrmJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmVisit" ADD CONSTRAINT "CrmVisit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmVisit" ADD CONSTRAINT "CrmVisit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmVisit" ADD CONSTRAINT "CrmVisit_crewId_fkey" FOREIGN KEY ("crewId") REFERENCES "Crew"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmVisitLine" ADD CONSTRAINT "CrmVisitLine_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CrmVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmTimeEntry" ADD CONSTRAINT "CrmTimeEntry_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CrmVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A point rule the owner can switch on under Game Plan > Team. It starts OFF:
-- nothing about how crews earn points changes until it is turned on.
INSERT INTO "PointRule" ("id", "label", "points", "autoKey", "active", "sortOrder") VALUES
  ('pr_crm_checklist', 'Visit checklist fully ticked', 5, 'crm_checklist', false, 20)
ON CONFLICT DO NOTHING;
