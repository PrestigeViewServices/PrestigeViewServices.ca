-- Game Plan Phase 1: sign-in safety, an honest points ledger, private photos.
--
-- Safe on production data: every statement ADDS a column, table or index.
-- Nothing is dropped, renamed or rewritten, and no existing row changes.
--   * New columns are nullable or carry a default, so existing rows are valid.
--   * "PointEntry"."dedupeKey" is NULL on every existing row, so the unique
--     index cannot fail on old duplicates. It only binds awards made from now on.
--   * The PointEntry -> CrewMember link changes from CASCADE to RESTRICT: a
--     person with points can no longer be erased together with their history.
--     The rule changes; no data does.

-- DropForeignKey
ALTER TABLE "PointEntry" DROP CONSTRAINT "PointEntry_memberId_fkey";

-- AlterTable
ALTER TABLE "CrewMember" ADD COLUMN     "deviceVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "failedPinCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "pinSetAt" TIMESTAMP(3),
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PointEntry" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedByName" TEXT,
ADD COLUMN     "awardedByKind" TEXT,
ADD COLUMN     "awardedByMemberId" TEXT,
ADD COLUMN     "awardedByName" TEXT,
ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'approved',
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedByName" TEXT;

-- CreateTable
CREATE TABLE "CrewEnrollment" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrewPhoto" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "thumbPublicId" TEXT,
    "crewId" TEXT,
    "stopId" TEXT,
    "issueId" TEXT,
    "uploadedById" TEXT,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CrewPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrewEnrollment_tokenHash_key" ON "CrewEnrollment"("tokenHash");

-- CreateIndex
CREATE INDEX "CrewEnrollment_memberId_idx" ON "CrewEnrollment"("memberId");

-- CreateIndex
CREATE INDEX "CrewPhoto_stopId_idx" ON "CrewPhoto"("stopId");

-- CreateIndex
CREATE INDEX "CrewPhoto_issueId_idx" ON "CrewPhoto"("issueId");

-- CreateIndex
CREATE INDEX "CrewPhoto_crewId_createdAt_idx" ON "CrewPhoto"("crewId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PointEntry_dedupeKey_key" ON "PointEntry"("dedupeKey");

-- CreateIndex
CREATE INDEX "PointEntry_status_idx" ON "PointEntry"("status");

-- AddForeignKey
ALTER TABLE "PointEntry" ADD CONSTRAINT "PointEntry_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CrewMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewEnrollment" ADD CONSTRAINT "CrewEnrollment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CrewMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

