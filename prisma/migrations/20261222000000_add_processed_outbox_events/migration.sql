CREATE TABLE "processed_outbox_events" (
    "id" TEXT NOT NULL,
    "outbox_id" TEXT NOT NULL,
    "key_digest" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_outbox_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "processed_outbox_events_key_digest_key"
    ON "processed_outbox_events"("key_digest");

CREATE INDEX "processed_outbox_events_outbox_id_idx"
    ON "processed_outbox_events"("outbox_id");
