-- Preserve the exact serialized event used for HMAC verification.
ALTER TABLE "ActionAuditEvent"
  ADD COLUMN "eventPayload" TEXT;
