-- CRM Phase 5: invoices, payments, client credit and payment schedules.
-- Additive only: five new tables, three columns on Customer, one on CrmVisit.

-- AlterTable
ALTER TABLE "CrmVisit" ADD COLUMN     "invoiceId" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "hubLinkVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "qboCustomerId" TEXT,
ADD COLUMN     "stripeCustomerId" TEXT;

-- CreateTable
CREATE TABLE "CrmInvoice" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "jobId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'standard',
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "issueDate" TEXT,
    "dueDate" TEXT,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "terms" TEXT,
    "linkVersion" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "qboInvoiceId" TEXT,
    "qboSyncedAt" TIMESTAMP(3),
    "qboError" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "qtyHundredths" INTEGER NOT NULL DEFAULT 100,
    "unitPriceCents" INTEGER NOT NULL DEFAULT 0,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "visitId" TEXT,

    CONSTRAINT "CrmInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmPayment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "appliedCents" INTEGER NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stripeId" TEXT,
    "refundOfId" TEXT,
    "qboPaymentId" TEXT,
    "qboSyncedAt" TIMESTAMP(3),
    "qboError" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmCreditEntry" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "invoiceId" TEXT,
    "paymentId" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmCreditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmInstallment" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "invoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrmInvoice_number_key" ON "CrmInvoice"("number");

-- CreateIndex
CREATE INDEX "CrmInvoice_status_dueDate_idx" ON "CrmInvoice"("status", "dueDate");

-- CreateIndex
CREATE INDEX "CrmInvoice_customerId_createdAt_idx" ON "CrmInvoice"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CrmInvoice_jobId_idx" ON "CrmInvoice"("jobId");

-- CreateIndex
CREATE INDEX "CrmInvoiceLine_invoiceId_sort_idx" ON "CrmInvoiceLine"("invoiceId", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "CrmPayment_stripeId_key" ON "CrmPayment"("stripeId");

-- CreateIndex
CREATE INDEX "CrmPayment_customerId_receivedAt_idx" ON "CrmPayment"("customerId", "receivedAt");

-- CreateIndex
CREATE INDEX "CrmPayment_invoiceId_idx" ON "CrmPayment"("invoiceId");

-- CreateIndex
CREATE INDEX "CrmPayment_receivedAt_idx" ON "CrmPayment"("receivedAt");

-- CreateIndex
CREATE INDEX "CrmCreditEntry_customerId_createdAt_idx" ON "CrmCreditEntry"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CrmInstallment_invoiceId_key" ON "CrmInstallment"("invoiceId");

-- CreateIndex
CREATE INDEX "CrmInstallment_status_dueDate_idx" ON "CrmInstallment"("status", "dueDate");

-- CreateIndex
CREATE INDEX "CrmInstallment_jobId_sort_idx" ON "CrmInstallment"("jobId", "sort");

-- CreateIndex
CREATE INDEX "CrmVisit_invoiceId_idx" ON "CrmVisit"("invoiceId");

-- AddForeignKey
ALTER TABLE "CrmVisit" ADD CONSTRAINT "CrmVisit_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CrmInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInvoice" ADD CONSTRAINT "CrmInvoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInvoice" ADD CONSTRAINT "CrmInvoice_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInvoice" ADD CONSTRAINT "CrmInvoice_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CrmJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInvoiceLine" ADD CONSTRAINT "CrmInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CrmInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmPayment" ADD CONSTRAINT "CrmPayment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmPayment" ADD CONSTRAINT "CrmPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CrmInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmCreditEntry" ADD CONSTRAINT "CrmCreditEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInstallment" ADD CONSTRAINT "CrmInstallment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CrmJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInstallment" ADD CONSTRAINT "CrmInstallment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmInstallment" ADD CONSTRAINT "CrmInstallment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "CrmInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

