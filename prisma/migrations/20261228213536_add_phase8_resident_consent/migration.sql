-- CreateEnum
CREATE TYPE "ResidentBenefitProgram" AS ENUM ('SNAP', 'MEDICAID', 'TANF', 'CCDF', 'LIHEAP', 'GENERAL_SERVICES');

-- CreateEnum
CREATE TYPE "ResidentConsentPurpose" AS ENUM ('APPLICATION_COORDINATION', 'DOCUMENT_COORDINATION', 'DEADLINE_MONITORING', 'REDETERMINATION_SUPPORT', 'APPEAL_COORDINATION', 'CASE_MANAGEMENT', 'RESIDENT_SUPPORT', 'AUTHORIZED_INTEGRATION');

-- CreateEnum
CREATE TYPE "ResidentConsentPermission" AS ENUM ('READ_APPLICATION_STATUS', 'READ_OBLIGATIONS', 'READ_DEADLINES', 'READ_DOCUMENT_METADATA', 'UPDATE_COORDINATION_RECORDS', 'CREATE_COORDINATION_RECORDS', 'RECEIVE_NOTIFICATIONS', 'SHARE_WITH_AUTHORIZED_SERVICE');

-- CreateEnum
CREATE TYPE "ResidentConsentRecipient" AS ENUM ('FSSA_AUTO_APPLY', 'UNIFIED_RESIDENT_SERVICES', 'PUBLIC_BENEFITS_MODERNIZATION', 'FAMILY_STABILITY_PREVENTION', 'PERFORMANCE_ACCOUNTABILITY', 'BEAST_INTEGRATION_GATEWAY');

-- CreateEnum
CREATE TYPE "ResidentConsentStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ResidentConsentAuditAction" AS ENUM ('CONSENT_CREATED', 'CONSENT_REVOKED', 'CONSENT_EXPIRED');

-- CreateTable
CREATE TABLE "resident_consents" (
    "consent_id" TEXT NOT NULL,
    "resident_id" TEXT NOT NULL,
    "contract_version" TEXT NOT NULL,
    "purpose" "ResidentConsentPurpose" NOT NULL,
    "programs" "ResidentBenefitProgram"[],
    "permissions" "ResidentConsentPermission"[],
    "recipient" "ResidentConsentRecipient" NOT NULL,
    "status" "ResidentConsentStatus" NOT NULL DEFAULT 'ACTIVE',
    "issued_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "resident_consents_pkey" PRIMARY KEY ("consent_id")
);

-- CreateTable
CREATE TABLE "resident_consent_audit_events" (
    "id" TEXT NOT NULL,
    "consent_id" TEXT NOT NULL,
    "resident_id" TEXT NOT NULL,
    "action" "ResidentConsentAuditAction" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "reason" TEXT,

    CONSTRAINT "resident_consent_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "action_processed_events" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "idempotency_digest" TEXT NOT NULL,
    "correlation_id" TEXT NOT NULL,
    "source_system" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "persisted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "action_processed_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resident_consents_resident_id_status_idx" ON "resident_consents"("resident_id", "status");

-- CreateIndex
CREATE INDEX "resident_consents_resident_id_purpose_recipient_status_idx" ON "resident_consents"("resident_id", "purpose", "recipient", "status");

-- CreateIndex
CREATE INDEX "resident_consents_expires_at_status_idx" ON "resident_consents"("expires_at", "status");

-- CreateIndex
CREATE INDEX "resident_consent_audit_events_consent_id_occurred_at_idx" ON "resident_consent_audit_events"("consent_id", "occurred_at");

-- CreateIndex
CREATE INDEX "resident_consent_audit_events_resident_id_occurred_at_idx" ON "resident_consent_audit_events"("resident_id", "occurred_at");

-- CreateIndex
CREATE INDEX "resident_consent_audit_events_action_occurred_at_idx" ON "resident_consent_audit_events"("action", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "action_processed_events_event_id_key" ON "action_processed_events"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "action_processed_events_idempotency_digest_key" ON "action_processed_events"("idempotency_digest");

-- CreateIndex
CREATE INDEX "action_processed_events_correlation_id_idx" ON "action_processed_events"("correlation_id");

-- CreateIndex
CREATE INDEX "action_processed_events_persisted_at_idx" ON "action_processed_events"("persisted_at");

-- AddForeignKey
ALTER TABLE "resident_consent_audit_events" ADD CONSTRAINT "resident_consent_audit_events_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "resident_consents"("consent_id") ON DELETE RESTRICT ON UPDATE CASCADE;
