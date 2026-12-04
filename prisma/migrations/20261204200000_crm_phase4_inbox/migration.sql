-- CRM Phase 4: reminders and inbox. Additive only: new tables and new
-- nullable or defaulted columns. Nothing is dropped or rewritten.

-- AlterTable
ALTER TABLE "CrmVisit" ADD COLUMN     "clientReply" TEXT,
ADD COLUMN     "clientReplyAt" TIMESTAMP(3),
ADD COLUMN     "linkVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CrmThread" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "unread" BOOLEAN NOT NULL DEFAULT false,
    "flag" TEXT,
    "assignedTo" TEXT,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastPreview" TEXT,
    "lastDirection" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "address" TEXT,
    "authorName" TEXT,
    "outboxId" TEXT,
    "providerId" TEXT,
    "visitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmTemplate" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "division" TEXT NOT NULL DEFAULT '',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmReminderRule" (
    "id" TEXT NOT NULL,
    "division" TEXT NOT NULL DEFAULT '',
    "firstHours" INTEGER,
    "secondHours" INTEGER,
    "sms" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT true,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmReminderRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSavedReply" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmSavedReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmThread_customerId_key" ON "CrmThread"("customerId");

-- CreateIndex
CREATE INDEX "CrmThread_status_lastAt_idx" ON "CrmThread"("status", "lastAt");

-- CreateIndex
CREATE INDEX "CrmThread_phone_idx" ON "CrmThread"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "CrmMessage_outboxId_key" ON "CrmMessage"("outboxId");

-- CreateIndex
CREATE UNIQUE INDEX "CrmMessage_providerId_key" ON "CrmMessage"("providerId");

-- CreateIndex
CREATE INDEX "CrmMessage_threadId_createdAt_idx" ON "CrmMessage"("threadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmTemplate_kind_channel_division_key" ON "CrmTemplate"("kind", "channel", "division");

-- CreateIndex
CREATE UNIQUE INDEX "CrmReminderRule_division_key" ON "CrmReminderRule"("division");

-- AddForeignKey
ALTER TABLE "CrmThread" ADD CONSTRAINT "CrmThread_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmMessage" ADD CONSTRAINT "CrmMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "CrmThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

