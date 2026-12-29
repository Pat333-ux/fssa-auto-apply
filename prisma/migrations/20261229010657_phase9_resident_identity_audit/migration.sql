-- CreateEnum
CREATE TYPE "ResidentIdentityAuditAction" AS ENUM ('IDENTITY_CREATED', 'IDENTITY_DISABLED', 'IDENTITY_REVOKED');

-- CreateTable
CREATE TABLE "resident_identity_audit_events" (
    "id" TEXT NOT NULL,
    "identity_id" TEXT NOT NULL,
    "resident_id" TEXT NOT NULL,
    "action" "ResidentIdentityAuditAction" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "actor_id" TEXT NOT NULL,
    "reason" TEXT,

    CONSTRAINT "resident_identity_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resident_identity_audit_events_identity_id_occurred_at_idx" ON "resident_identity_audit_events"("identity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "resident_identity_audit_events_resident_id_occurred_at_idx" ON "resident_identity_audit_events"("resident_id", "occurred_at");

-- CreateIndex
CREATE INDEX "resident_identity_audit_events_action_occurred_at_idx" ON "resident_identity_audit_events"("action", "occurred_at");

-- AddForeignKey
ALTER TABLE "resident_identity_audit_events" ADD CONSTRAINT "resident_identity_audit_events_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "resident_identities"("identity_id") ON DELETE RESTRICT ON UPDATE CASCADE;
