import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from "vitest";

import {
  ActionAuditRepository
} from "../../../src/intelligence/action-engine/persistence/action-audit.repository.js";

import type {
  ActionAuditEvent
} from "../../../src/intelligence/action-engine/types.js";

const DATABASE_URL =
  process.env.AUDIT_CONCURRENCY_DATABASE_URL;

const RUN_ENABLED =
  process.env.RUN_AUDIT_CONCURRENCY_TESTS === "true" &&
  Boolean(DATABASE_URL);

const auditDescribe = RUN_ENABLED ? describe : describe.skip;

const SECRET =
  "test-only-concurrent-audit-secret-at-least-32-bytes";

const CONCURRENT_WRITES = 8;

let prisma: PrismaClient;
let repository: ActionAuditRepository;
let actionIds: string[] = [];

auditDescribe(
  "ActionAuditRepository PostgreSQL concurrency",
  () => {
    beforeAll(async () => {
      if (!DATABASE_URL) {
        throw new Error(
          "AUDIT_CONCURRENCY_DATABASE_URL is required."
        );
      }

      prisma = new PrismaClient({
        datasources: {
          db: {
            url: DATABASE_URL
          }
        }
      });

      await prisma.$connect();

      const databaseIdentity = await prisma.$queryRaw<
        Array<{ database_name: string }>
      >`SELECT current_database() AS database_name`;

      if (
        databaseIdentity[0]?.database_name !==
        "fssa_audit_concurrency_test"
      ) {
        throw new Error(
          "Concurrency test may only run against fssa_audit_concurrency_test."
        );
      }

      const existingRecords =
        await prisma.actionAuditEvent.count();

      if (existingRecords !== 0) {
        throw new Error(
          "Concurrency test database must contain zero audit records."
        );
      }

      repository = new ActionAuditRepository(prisma, {
        hmacSecret: SECRET,
        maxRecordsPerAction: 10,
        maxTransactionRetries: 10
      });
    });

    afterAll(async () => {
      if (!prisma) {
        return;
      }

      try {
        if (actionIds.length > 0) {
          await prisma.actionAuditEvent.deleteMany({
            where: {
              actionId: {
                in: actionIds
              }
            }
          });

          await prisma.residentAction.deleteMany({
            where: {
              actionId: {
                in: actionIds
              }
            }
          });
        }
      } finally {
        await prisma.$disconnect();
      }
    });

    it(
      "preserves a valid global hash chain during simultaneous writes",
      async () => {
        const batchId = randomUUID();

        actionIds = Array.from(
          { length: CONCURRENT_WRITES },
          (_, index) => `audit-concurrency-${batchId}-${index + 1}`
        );

        await prisma.residentAction.createMany({
          data: actionIds.map((actionId, index) => ({
            actionId,
            schemaVersion: "1.0.0",
            residentReference: `test-resident-${index + 1}`,
            category: "DOCUMENTATION",
            priority: "NORMAL",
            status: "IN_PROGRESS",
            title: "Concurrency audit test",
            description: "Test-only resident action.",
            recommendedAction: "No resident action required.",
            source: {
              sourceId: `test-source-${index + 1}`,
              sourceType: "SYSTEM_RULE",
              sourceReference: "concurrency-test",
              receivedAt: new Date().toISOString()
            },
            requiresHumanReview: false
          }))
        });

        const events: ActionAuditEvent[] =
          actionIds.map((actionId, index) => ({
            eventId: `audit-concurrency-event-${batchId}-${index + 1}`,
            actionId,
            eventType: "ACTION_STARTED",
            actorType: "SYSTEM",
            occurredAt: new Date().toISOString(),
            reason: "Automated concurrency integration test",
            metadata: {
              batchId,
              writeNumber: index + 1
            }
          }));

        const results = await Promise.all(
          events.map((event) =>
            repository.append(event)
          )
        );

        expect(results).toHaveLength(CONCURRENT_WRITES);

        const records = await repository.getAll();

        expect(records).toHaveLength(CONCURRENT_WRITES);

        const sequences = records.map(
          (record) => record.sequence
        );

        expect(sequences).toEqual(
          Array.from(
            { length: CONCURRENT_WRITES },
            (_, index) => index + 1
          )
        );

        expect(records[0].previousHash).toBe("GENESIS");

        for (let index = 1; index < records.length; index++) {
          expect(records[index].previousHash).toBe(
            records[index - 1].eventHash
          );
        }

        const verification =
          await repository.verifyChain();

        expect(verification).toEqual({
          valid: true,
          verifiedRecords: CONCURRENT_WRITES
        });
      },
      30_000
    );
  }
);
