-- Client tasks: a to-do list on each client's file (call back, drop off a
-- sign, check a repair). Additive only: one new table, nothing changed.
CREATE TABLE "CrmTask" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "dueOn" TEXT,
    "assignedEmail" TEXT,
    "assignedName" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneByName" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmTask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CrmTask_customerId_doneAt_idx" ON "CrmTask"("customerId", "doneAt");
CREATE INDEX "CrmTask_doneAt_dueOn_idx" ON "CrmTask"("doneAt", "dueOn");

ALTER TABLE "CrmTask" ADD CONSTRAINT "CrmTask_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrmTask" ADD CONSTRAINT "CrmTask_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
