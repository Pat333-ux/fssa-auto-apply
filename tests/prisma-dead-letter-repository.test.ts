import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import {
  PrismaDeadLetterRepository,
} from "../src/services/prisma-dead-letter-repository.js";

import type {
  DeadLetterEvent,
  DeadLetterRecord,
  DeadLetterRepository,
} from "../src/services/dead-letter-manager.js";

const NOW = new Date("2026-12-30T12:00:00.000Z");
const NOW_ISO = NOW.toISOString();

function createRecord(
  overrides: Partial<DeadLetterRecord> = {},
): DeadLetterRecord {
  return {
    deadLetterId: "dead-letter-001",
    jobId: "job-001",
    queueName: "resident-notifications",
    jobType: "RESIDENT_NOTIFICATION",
    residentId: "resident-001",
    payloadReference: "payload://resident-notification/job-001",
    status: "QUARANTINED",
    failureCategory: "INTEGRATION",
    failureCode: "DELIVERY_FAILED",
    failureMessage: "Notification delivery failed.",
    attemptCount: 3,
    maximumAttempts: 5,
    firstFailedAt: NOW_ISO,
    lastFailedAt: NOW_ISO,
    nextRetryAt: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    version: 1,
    ...overrides,
  };
}

function createPrismaRow(
  record: DeadLetterRecord = createRecord(),
) {
  return {
    ...record,
    firstFailedAt: new Date(record.firstFailedAt),
    lastFailedAt: new Date(record.lastFailedAt),
    nextRetryAt: record.nextRetryAt
      ? new Date(record.nextRetryAt)
      : null,
    resolvedAt: record.resolvedAt
      ? new Date(record.resolvedAt)
      : null,
  };
}

function createMockPrisma() {
  const row = createPrismaRow();

  const tx = {
    deadLetterRecord: {
      findUnique: vi.fn(async () => row),
      create: vi.fn(async () => row),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => [row]),
    },
    deadLetterAuditEvent: {
      create: vi.fn(async () => ({})),
    },
    deadLetterRetryOutbox: {
      create: vi.fn(async () => ({})),
    },
  };

  const $transaction = vi.fn(
    async (
      operation: (transaction: typeof tx) => Promise<unknown>,
      _options?: unknown,
    ) => operation(tx),
  );

  const prisma = {
    ...tx,
    $transaction,
  } as unknown as PrismaClient;

  return { prisma, tx, $transaction, row };
}

async function getTransactionRepository(
  repository: PrismaDeadLetterRepository,
): Promise<DeadLetterRepository> {
  let transactionRepository: DeadLetterRepository | undefined;

  await repository.transaction(async (transaction) => {
    transactionRepository = transaction;
  });

  if (!transactionRepository) {
    throw new Error("Transaction repository was not provided.");
  }

  return transactionRepository;
}

describe("PrismaDeadLetterRepository", () => {
  it("maps database dates to ISO strings when finding a record", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);

    const result = await repository.findById("dead-letter-001");

    expect(tx.deadLetterRecord.findUnique).toHaveBeenCalledWith({
      where: { deadLetterId: "dead-letter-001" },
    });

    expect(result).toEqual(createRecord());
    expect(result?.firstFailedAt).toBe(NOW_ISO);
    expect(result?.lastFailedAt).toBe(NOW_ISO);
  });

  it("returns null when a record does not exist", async () => {
    const { prisma, tx } = createMockPrisma();
    tx.deadLetterRecord.findUnique.mockResolvedValueOnce(null as never);

    const repository = new PrismaDeadLetterRepository(prisma);

    await expect(repository.findById("missing")).resolves.toBeNull();
  });

  it("creates a record with database Date values", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);
    const record = createRecord();

    await repository.create(record);

    expect(tx.deadLetterRecord.create).toHaveBeenCalledWith({
      data: {
        deadLetterId: record.deadLetterId,
        jobId: record.jobId,
        queueName: record.queueName,
        jobType: record.jobType,
        residentId: record.residentId,
        payloadReference: record.payloadReference,
        status: record.status,
        failureCategory: record.failureCategory,
        failureCode: record.failureCode,
        failureMessage: record.failureMessage,
        attemptCount: record.attemptCount,
        maximumAttempts: record.maximumAttempts,
        firstFailedAt: NOW,
        lastFailedAt: NOW,
        nextRetryAt: null,
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
        version: record.version,
      },
    });
  });

  it("uses the expected version for optimistic updates", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);

    const updated = createRecord({
      status: "RETRY_SCHEDULED",
      nextRetryAt: "2026-12-30T12:01:00.000Z",
      version: 2,
    });

    await expect(
      repository.update("dead-letter-001", 1, updated),
    ).resolves.toBe(true);

    expect(tx.deadLetterRecord.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          deadLetterId: "dead-letter-001",
          version: 1,
        },
      }),
    );

    tx.deadLetterRecord.updateMany.mockResolvedValueOnce({
      count: 0,
    });

    await expect(
      repository.update("dead-letter-001", 1, updated),
    ).resolves.toBe(false);
  });

  it("filters and paginates dead-letter records", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);

    const result = await repository.list({
      status: "QUARANTINED",
      queueName: "resident-notifications",
      limit: 20,
      offset: 5,
    });

    expect(tx.deadLetterRecord.findMany).toHaveBeenCalledWith({
      where: {
        status: "QUARANTINED",
        queueName: "resident-notifications",
      },
      orderBy: { lastFailedAt: "desc" },
      skip: 5,
      take: 20,
    });

    expect(result).toEqual([createRecord()]);
  });

  it("runs operations through a ReadCommitted Prisma transaction", async () => {
    const { prisma, $transaction } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);

    let receivedRepository: DeadLetterRepository | undefined;

    await repository.transaction(async (transaction) => {
      receivedRepository = transaction;
    });

    expect($transaction).toHaveBeenCalledWith(
      expect.any(Function),
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );

    expect(receivedRepository).toBeDefined();
    expect(receivedRepository).not.toBe(repository);
  });

  it("writes audit events through the transaction-scoped repository", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);
    const transaction = await getTransactionRepository(repository);

    const event: DeadLetterEvent = {
      eventId: "event-001",
      deadLetterId: "dead-letter-001",
      eventType: "DEAD_LETTER_RETRY_SCHEDULED",
      actorId: "admin-001",
      actorRole: "agency_admin",
      occurredAt: NOW_ISO,
      details: {
        reason: "Manual retry approved",
        version: 2,
      },
    };

    expect(transaction.appendAuditEvent).toBeTypeOf("function");

    await transaction.appendAuditEvent?.(event);

    expect(tx.deadLetterAuditEvent.create).toHaveBeenCalledWith({
      data: {
        eventId: event.eventId,
        deadLetterId: event.deadLetterId,
        eventType: event.eventType,
        actorId: event.actorId,
        actorRole: event.actorRole,
        occurredAt: NOW,
        details: event.details as Prisma.InputJsonValue,
      },
    });
  });

  it("writes explicit retry identity and attempt values to the outbox", async () => {
    const { prisma, tx } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);
    const transaction = await getTransactionRepository(repository);

    const retry = {
      deadLetterId: "dead-letter-001",
      attemptCount: 4,
      jobId: "job-001",
      queueName: "resident-notifications",
      jobType: "RESIDENT_NOTIFICATION",
      payloadReference: "payload://resident-notification/job-001",
      runAt: "2026-12-30T12:01:00.000Z",
      idempotencyKey: "dead-letter-001:4",
    };

    expect(transaction.enqueueRetry).toBeTypeOf("function");

    await transaction.enqueueRetry?.(retry);

    expect(tx.deadLetterRetryOutbox.create).toHaveBeenCalledWith({
      data: {
        deadLetterId: retry.deadLetterId,
        attemptCount: retry.attemptCount,
        jobId: retry.jobId,
        queueName: retry.queueName,
        jobType: retry.jobType,
        payloadReference: retry.payloadReference,
        runAt: new Date(retry.runAt),
        idempotencyKey: retry.idempotencyKey,
      },
    });
  });

  it("does not expose audit or retry-outbox writes outside a transaction", () => {
    const { prisma } = createMockPrisma();
    const repository = new PrismaDeadLetterRepository(prisma);

    expect(repository.appendAuditEvent).toBeUndefined();
    expect(repository.enqueueRetry).toBeUndefined();
  });
});
