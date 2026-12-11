-- CreateEnum
CREATE TYPE "ProgramType" AS ENUM ('SNAP', 'MEDICAID', 'TANF', 'CCDF', 'LIHEAP');

-- CreateEnum
CREATE TYPE "CaseStatus" AS ENUM ('INTAKE_DRAFT', 'CONSENT_PENDING', 'READY_FOR_SUBMISSION', 'SUBMITTED', 'APPROVED', 'DENIED', 'APPEAL_PENDING', 'SEALED');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('GRANTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ObligationStatus" AS ENUM ('PENDING', 'SATISFIED', 'WAIVED', 'OVERDUE');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'DELIVERED', 'DEAD_LETTER');

-- CreateTable
CREATE TABLE "ApplicationCase" (
    "id" TEXT NOT NULL,
    "caseRef" TEXT NOT NULL,
    "program" "ProgramType" NOT NULL,
    "county" TEXT NOT NULL DEFAULT 'VIGO',
    "status" "CaseStatus" NOT NULL DEFAULT 'INTAKE_DRAFT',
    "applicantPayload" JSONB NOT NULL,
    "targetDivisions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "portalConfirmation" TEXT,
    "submittedAt" TIMESTAMP(3),
    "redeterminationDue" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" "ConsentStatus" NOT NULL DEFAULT 'GRANTED',
    "signatureDigest" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgencyNotice" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "noticeType" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "rawPayloadHash" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgencyNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Obligation" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "ObligationStatus" NOT NULL DEFAULT 'PENDING',
    "satisfiedAt" TIMESTAMP(3),
    "waivedBy" TEXT,
    "waiverNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Obligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventOutbox" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "caseRef" TEXT NOT NULL,
    "program" "ProgramType" NOT NULL,
    "targetDivisions" TEXT[],
    "consentActive" BOOLEAN NOT NULL DEFAULT true,
    "urgency" TEXT NOT NULL DEFAULT 'NORMAL',
    "payload" JSONB NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "caseRef" TEXT,
    "action" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FssaApplication" (
    "id" TEXT NOT NULL,
    "applicantUuid" TEXT NOT NULL,
    "county" TEXT NOT NULL DEFAULT 'Vigo',
    "programType" TEXT NOT NULL,
    "householdSize" INTEGER NOT NULL,
    "grossMonthlyIncome" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_SUBMISSION',
    "submissionPayload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FssaApplication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationCase_caseRef_key" ON "ApplicationCase"("caseRef");

-- CreateIndex
CREATE INDEX "ApplicationCase_status_redeterminationDue_idx" ON "ApplicationCase"("status", "redeterminationDue");

-- CreateIndex
CREATE INDEX "ApplicationCase_program_county_idx" ON "ApplicationCase"("program", "county");

-- CreateIndex
CREATE INDEX "ConsentRecord_caseId_status_idx" ON "ConsentRecord"("caseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AgencyNotice_externalRef_key" ON "AgencyNotice"("externalRef");

-- CreateIndex
CREATE INDEX "AgencyNotice_caseId_receivedAt_idx" ON "AgencyNotice"("caseId", "receivedAt");

-- CreateIndex
CREATE INDEX "Obligation_status_dueAt_idx" ON "Obligation"("status", "dueAt");

-- CreateIndex
CREATE INDEX "Obligation_caseId_idx" ON "Obligation"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "EventOutbox_idempotencyKey_key" ON "EventOutbox"("idempotencyKey");

-- CreateIndex
CREATE INDEX "EventOutbox_status_nextAttemptAt_idx" ON "EventOutbox"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "AuditLog_caseId_occurredAt_idx" ON "AuditLog"("caseId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_caseRef_idx" ON "AuditLog"("caseRef");

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ApplicationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgencyNotice" ADD CONSTRAINT "AgencyNotice_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ApplicationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Obligation" ADD CONSTRAINT "Obligation_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "ApplicationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
