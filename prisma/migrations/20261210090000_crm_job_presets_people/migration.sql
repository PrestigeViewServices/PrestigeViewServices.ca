-- Job presets, people on jobs and visits, and booking confirmations.
-- Additive only: one new table and new nullable columns. No existing row is changed.

CREATE TABLE "CrmJobPreset" (
    "id" TEXT NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "division" TEXT NOT NULL DEFAULT 'other',
    "description" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'one_off',
    "repeat" TEXT,
    "durationMin" INTEGER,
    "checklist" JSONB,
    "instructions" TEXT,
    "lines" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmJobPreset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CrmJobPreset_key_key" ON "CrmJobPreset"("key");
CREATE INDEX "CrmJobPreset_active_division_sort_idx" ON "CrmJobPreset"("active", "division", "sort");

ALTER TABLE "CrmJob" ADD COLUMN "assignees" JSONB;

ALTER TABLE "CrmVisit" ADD COLUMN "assignees" JSONB;
ALTER TABLE "CrmVisit" ADD COLUMN "confirmSentAt" TIMESTAMP(3);
ALTER TABLE "CrmVisit" ADD COLUMN "confirmSentVia" TEXT;
