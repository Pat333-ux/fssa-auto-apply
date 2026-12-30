CREATE TYPE "dead_letter_status" AS ENUM (
    'QUARANTINED',
    'RETRY_SCHEDULED',
    'RETRYING',
    'RESOLVED',
    'DISCARDED'
);

CREATE TYPE "dead_letter_failure_category" AS ENUM (
    'VALIDATION',
    'AUTHORIZATION',
    'DEPENDENCY_UNAVAILABLE',
    'TIMEOUT',
    'RATE_LIMIT',
    'DATABASE',
    'INTEGRATION',
    'UNKNOWN'
);

CREATE TYPE "dead_letter_audit_event_type" AS ENUM (
    'DEAD_LETTER_CREATED',
    'DEAD_LETTER_RETRY_SCHEDULED',
    'DEAD_LETTER_RETRY_STARTED',
    'DEAD_LETTER_RESOLVED',
    'DEAD_LETTER_DISCARDED'
);

CREATE TYPE "dead_letter_actor_role" AS ENUM (
    'system',
    'case_worker',
    'agency_worker',
    'agency_admin',
    'oversight',
    'platform_admin'
);

CREATE TYPE "dead_letter_retry_delivery_status" AS ENUM (
    'PENDING',
    'PROCESSING',
    'DELIVERED',
    'FAILED'
);

CREATE TABLE "dead_letter_records" (
    "dead_letter_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "job_type" TEXT NOT NULL,
    "resident_id" TEXT,
    "payload_reference" TEXT NOT NULL,
    "status" "dead_letter_status" NOT NULL,
    "failure_category" "dead_letter_failure_category" NOT NULL,
    "failure_code" TEXT NOT NULL,
    "failure_message" TEXT NOT NULL,
    "attempt_count" INTEGER NOT NULL,
    "maximum_attempts" INTEGER NOT NULL,
    "first_failed_at" TIMESTAMP(3) NOT NULL,
    "last_failed_at" TIMESTAMP(3) NOT NULL,
    "next_retry_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,
    "resolution_note" TEXT,
    "version" INTEGER NOT NULL,

    CONSTRAINT "dead_letter_records_pkey"
        PRIMARY KEY ("dead_letter_id")
);

CREATE TABLE "dead_letter_audit_events" (
    "event_id" TEXT NOT NULL,
    "dead_letter_id" TEXT NOT NULL,
    "event_type" "dead_letter_audit_event_type" NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_role" "dead_letter_actor_role" NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dead_letter_audit_events_pkey"
        PRIMARY KEY ("event_id"),

    CONSTRAINT "dead_letter_audit_events_dead_letter_id_fkey"
        FOREIGN KEY ("dead_letter_id")
        REFERENCES "dead_letter_records"("dead_letter_id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "dead_letter_retry_outbox" (
    "id" TEXT NOT NULL,
    "dead_letter_id" TEXT NOT NULL,
    "attempt_count" INTEGER NOT NULL,
    "job_id" TEXT NOT NULL,
    "queue_name" TEXT NOT NULL,
    "job_type" TEXT NOT NULL,
    "payload_reference" TEXT NOT NULL,
    "run_at" TIMESTAMP(3) NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "dead_letter_retry_delivery_status" NOT NULL DEFAULT 'PENDING',
    "claim_token" TEXT,
    "claimed_at" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dead_letter_retry_outbox_pkey"
        PRIMARY KEY ("id"),

    CONSTRAINT "dead_letter_retry_outbox_dead_letter_id_fkey"
        FOREIGN KEY ("dead_letter_id")
        REFERENCES "dead_letter_records"("dead_letter_id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "dead_letter_records_status_next_retry_at_idx"
    ON "dead_letter_records"("status", "next_retry_at");

CREATE INDEX "dead_letter_records_queue_name_status_idx"
    ON "dead_letter_records"("queue_name", "status");

CREATE INDEX "dead_letter_records_job_id_idx"
    ON "dead_letter_records"("job_id");

CREATE INDEX "dead_letter_records_resident_id_status_idx"
    ON "dead_letter_records"("resident_id", "status");

CREATE INDEX "dead_letter_audit_events_dead_letter_id_occurred_at_idx"
    ON "dead_letter_audit_events"("dead_letter_id", "occurred_at");

CREATE INDEX "dead_letter_audit_events_event_type_occurred_at_idx"
    ON "dead_letter_audit_events"("event_type", "occurred_at");

CREATE INDEX "dead_letter_audit_events_actor_id_occurred_at_idx"
    ON "dead_letter_audit_events"("actor_id", "occurred_at");

CREATE UNIQUE INDEX "dead_letter_retry_outbox_idempotency_key_key"
    ON "dead_letter_retry_outbox"("idempotency_key");

CREATE UNIQUE INDEX "dead_letter_retry_outbox_dead_letter_id_attempt_count_key"
    ON "dead_letter_retry_outbox"("dead_letter_id", "attempt_count");

CREATE INDEX "dead_letter_retry_outbox_status_next_attempt_at_idx"
    ON "dead_letter_retry_outbox"("status", "next_attempt_at");

CREATE INDEX "dead_letter_retry_outbox_status_claimed_at_idx"
    ON "dead_letter_retry_outbox"("status", "claimed_at");

CREATE INDEX "dead_letter_retry_outbox_dead_letter_id_created_at_idx"
    ON "dead_letter_retry_outbox"("dead_letter_id", "created_at");
