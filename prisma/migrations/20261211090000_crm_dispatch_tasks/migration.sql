-- Visits sent to the PVS Dispatch To-do list.
-- Additive only: new nullable columns and one index. No existing row is changed.

ALTER TABLE "CrmVisit" ADD COLUMN "dispatchState" TEXT,
  ADD COLUMN "dispatchTaskId" TEXT,
  ADD COLUMN "dispatchSentAt" TIMESTAMP(3),
  ADD COLUMN "dispatchSyncedAt" TIMESTAMP(3),
  ADD COLUMN "dispatchError" TEXT,
  ADD COLUMN "dispatchDoneAt" TIMESTAMP(3),
  ADD COLUMN "dispatchDoneBy" TEXT,
  ADD COLUMN "dispatchPeople" TEXT;

CREATE INDEX "CrmVisit_dispatchState_date_idx" ON "CrmVisit"("dispatchState", "date");
