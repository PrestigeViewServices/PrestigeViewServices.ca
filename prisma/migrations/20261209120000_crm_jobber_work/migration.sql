-- Jobber transfer: jobs, visits and invoices brought over from Jobber keep
-- Jobber's id, so running the import again updates them instead of doubling
-- them. Additive only: three nullable columns and their unique indexes.
ALTER TABLE "CrmJob" ADD COLUMN "jobberJobId" TEXT;
ALTER TABLE "CrmVisit" ADD COLUMN "jobberVisitId" TEXT;
ALTER TABLE "CrmInvoice" ADD COLUMN "jobberInvoiceId" TEXT;

CREATE UNIQUE INDEX "CrmJob_jobberJobId_key" ON "CrmJob"("jobberJobId");
CREATE UNIQUE INDEX "CrmVisit_jobberVisitId_key" ON "CrmVisit"("jobberVisitId");
CREATE UNIQUE INDEX "CrmInvoice_jobberInvoiceId_key" ON "CrmInvoice"("jobberInvoiceId");
