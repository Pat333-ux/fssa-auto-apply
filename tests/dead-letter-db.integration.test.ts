import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const runDb = process.env.RUN_DB_INTEGRATION === "1";
const describeDb = runDb ? describe : describe.skip;

describeDb("dead-letter PostgreSQL integration", () => {
  const prisma = new PrismaClient();
  const deadLetterId = "dl_int_001";
  const outboxId = "outbox_int_001";
  const auditId = "aud_int_001";

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$executeRaw`
      DELETE FROM "dead_letter_audit_events" WHERE "dead_letter_id" = ${deadLetterId}
    `;
    await prisma.$executeRaw`
      DELETE FROM "dead_letter_retry_outbox" WHERE "dead_letter_id" = ${deadLetterId}
    `;
    await prisma.$executeRaw`
      DELETE FROM "dead_letter_records" WHERE "dead_letter_id" = ${deadLetterId}
    `;
    await prisma.$disconnect();
  });

  it("inserts, claims atomically, recovers stale claim, and enforces FK restrict", async () => {
    const now = new Date();
    const staleClaimedAt = new Date(now.getTime() - 10 * 60 * 1000);
    const staleCutoff = new Date(now.getTime() - 5 * 60 * 1000);

    await prisma.$executeRaw`
      INSERT INTO "dead_letter_records" (
        "dead_letter_id", "job_id", "queue_name", "job_type", "resident_id",
        "payload_reference", "status", "failure_category", "failure_code",
        "failure_message", "attempt_count", "maximum_attempts",
        "first_failed_at", "last_failed_at", "version"
      ) VALUES (
        ${deadLetterId}, 'job_int_001', 'fssa-intake', 'REDETERMINATION_CHECK', 'res_hash_int',
        'ref://int-1', 'RETRY_SCHEDULED'::"dead_letter_status",
        'TIMEOUT'::"dead_letter_failure_category", 'ERR_TIMEOUT',
        'Synthetic integration failure', 1, 3,
        ${now}, ${now}, 1
      )
    `;

    await prisma.$executeRaw`
      INSERT INTO "dead_letter_retry_outbox" (
        "id", "dead_letter_id", "attempt_count", "job_id", "queue_name",
        "job_type", "payload_reference", "run_at", "idempotency_key",
        "next_attempt_at", "updated_at"
      ) VALUES (
        ${outboxId}, ${deadLetterId}, 1, 'job_int_001', 'fssa-intake',
        'REDETERMINATION_CHECK', 'ref://int-1', ${now}, 'idem_int_001',
        ${now}, ${now}
      )
    `;

    await expect(
      prisma.$executeRaw`
        DELETE FROM "dead_letter_records" WHERE "dead_letter_id" = ${deadLetterId}
      `,
    ).rejects.toThrow();

    const claimed = await prisma.$queryRaw<
      Array<{ id: string; status: string; claim_token: string | null }>
    >`
      WITH picked AS (
        SELECT "id"
        FROM "dead_letter_retry_outbox"
        WHERE "id" = ${outboxId}
          AND "status" = 'PENDING'::"dead_letter_retry_delivery_status"
          AND "next_attempt_at" <= NOW()
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "dead_letter_retry_outbox" o
      SET
        "status" = 'PROCESSING'::"dead_letter_retry_delivery_status",
        "claim_token" = 'token_int_1',
        "claimed_at" = NOW(),
        "attempts" = o."attempts" + 1,
        "updated_at" = NOW()
      FROM picked
      WHERE o."id" = picked."id"
      RETURNING o."id", o."status", o."claim_token"
    `;
    expect(claimed).toEqual([
      { id: outboxId, status: "PROCESSING", claim_token: "token_int_1" },
    ]);

    await prisma.$executeRaw`
      UPDATE "dead_letter_retry_outbox"
      SET "claimed_at" = ${staleClaimedAt}
      WHERE "id" = ${outboxId}
    `;

    const recovered = await prisma.$queryRaw<
      Array<{ id: string; status: string; claim_token: string | null }>
    >`
      UPDATE "dead_letter_retry_outbox"
      SET
        "status" = 'PENDING'::"dead_letter_retry_delivery_status",
        "claim_token" = NULL,
        "claimed_at" = NULL,
        "updated_at" = NOW()
      WHERE "id" = ${outboxId}
        AND "status" = 'PROCESSING'::"dead_letter_retry_delivery_status"
        AND "claimed_at" < ${staleCutoff}
      RETURNING "id", "status", "claim_token"
    `;
    expect(recovered).toEqual([
      { id: outboxId, status: "PENDING", claim_token: null },
    ]);

    await prisma.$executeRaw`
      INSERT INTO "dead_letter_audit_events" (
        "event_id", "dead_letter_id", "event_type", "actor_id", "actor_role",
        "occurred_at", "details"
      ) VALUES (
        ${auditId}, ${deadLetterId},
        'DEAD_LETTER_RETRY_STARTED'::"dead_letter_audit_event_type",
        'vitest-runner', 'system'::"dead_letter_actor_role",
        ${now}, '{"recovered":true}'::jsonb
      )
    `;

    const audits = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count
      FROM "dead_letter_audit_events"
      WHERE "dead_letter_id" = ${deadLetterId}
    `;
    expect(Number(audits[0]?.count ?? 0)).toBe(1);
  });
});
