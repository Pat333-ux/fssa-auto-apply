-- BEAST 3.0
-- Align persistent audit records with shared action contracts.
-- Preserve existing audit records.

ALTER TABLE "ActionAuditEvent"
  ALTER COLUMN "actorId" DROP NOT NULL,
  ALTER COLUMN "reason" DROP NOT NULL,
  ADD COLUMN "previousStatus" TEXT,
  ADD COLUMN "newStatus" TEXT;
