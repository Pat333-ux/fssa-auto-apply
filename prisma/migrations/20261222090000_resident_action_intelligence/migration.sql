
-- ============================================================
-- BEAST 3.0
-- RESIDENT ACTION INTELLIGENCE 2.0
-- Phase 4: Persistent Database Migration
-- ============================================================

-- 1. Resident actions
CREATE TABLE "ResidentAction" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "residentReference" TEXT NOT NULL,
    "caseRef" TEXT,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "recommendedAction" TEXT NOT NULL,
    "source" JSONB NOT NULL,
    "deadline" JSONB,
    "requiresHumanReview" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "ResidentAction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ResidentAction_actionId_key"
ON "ResidentAction"("actionId");

CREATE INDEX "ResidentAction_residentReference_status_idx"
ON "ResidentAction"("residentReference", "status");

CREATE INDEX "ResidentAction_caseRef_idx"
ON "ResidentAction"("caseRef");

CREATE INDEX "ResidentAction_priority_status_idx"
ON "ResidentAction"("priority", "status");

CREATE INDEX "ResidentAction_category_createdAt_idx"
ON "ResidentAction"("category", "createdAt");

CREATE INDEX "ResidentAction_createdAt_idx"
ON "ResidentAction"("createdAt");


-- 2. Action recommendations
CREATE TABLE "ActionRecommendation" (
    "id" TEXT NOT NULL,
    "recommendationId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "rulesetVersion" TEXT NOT NULL,
    "requiresHumanApproval" BOOLEAN NOT NULL DEFAULT false,
    "contextSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionRecommendation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ActionRecommendation_recommendationId_key"
ON "ActionRecommendation"("recommendationId");

CREATE INDEX "ActionRecommendation_actionId_createdAt_idx"
ON "ActionRecommendation"("actionId", "createdAt");

CREATE INDEX "ActionRecommendation_rulesetVersion_idx"
ON "ActionRecommendation"("rulesetVersion");

ALTER TABLE "ActionRecommendation"
ADD CONSTRAINT "ActionRecommendation_actionId_fkey"
FOREIGN KEY ("actionId")
REFERENCES "ResidentAction"("actionId")
ON DELETE RESTRICT
ON UPDATE CASCADE;


-- 3. Action lifecycle transitions
CREATE TABLE "ActionLifecycleTransition" (
    "id" TEXT NOT NULL,
    "transitionId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionLifecycleTransition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ActionLifecycleTransition_transitionId_key"
ON "ActionLifecycleTransition"("transitionId");

CREATE INDEX "ActionLifecycleTransition_actionId_occurredAt_idx"
ON "ActionLifecycleTransition"("actionId", "occurredAt");

CREATE INDEX "ActionLifecycleTransition_actorType_actorId_idx"
ON "ActionLifecycleTransition"("actorType", "actorId");

CREATE INDEX "ActionLifecycleTransition_toStatus_occurredAt_idx"
ON "ActionLifecycleTransition"("toStatus", "occurredAt");

ALTER TABLE "ActionLifecycleTransition"
ADD CONSTRAINT "ActionLifecycleTransition_actionId_fkey"
FOREIGN KEY ("actionId")
REFERENCES "ResidentAction"("actionId")
ON DELETE RESTRICT
ON UPDATE CASCADE;


-- 4. Persistent audit events
CREATE TABLE "ActionAuditEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "previousHash" TEXT,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActionAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ActionAuditEvent_eventId_key"
ON "ActionAuditEvent"("eventId");

CREATE UNIQUE INDEX "ActionAuditEvent_sequence_key"
ON "ActionAuditEvent"("sequence");

CREATE UNIQUE INDEX "ActionAuditEvent_hash_key"
ON "ActionAuditEvent"("hash");

CREATE INDEX "ActionAuditEvent_actionId_sequence_idx"
ON "ActionAuditEvent"("actionId", "sequence");

CREATE INDEX "ActionAuditEvent_eventType_occurredAt_idx"
ON "ActionAuditEvent"("eventType", "occurredAt");

CREATE INDEX "ActionAuditEvent_actorType_actorId_idx"
ON "ActionAuditEvent"("actorType", "actorId");

ALTER TABLE "ActionAuditEvent"
ADD CONSTRAINT "ActionAuditEvent_actionId_fkey"
FOREIGN KEY ("actionId")
REFERENCES "ResidentAction"("actionId")
ON DELETE RESTRICT
ON UPDATE CASCADE;


-- ============================================================
-- END OF RESIDENT ACTION INTELLIGENCE MIGRATION
-- ============================================================
