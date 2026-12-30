import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";

import {
  ActionAuditRepository
} from "../../../src/intelligence/action-engine/persistence/action-audit.repository";

import type {
  ActionAuditEvent
} from "../../../src/intelligence/action-engine/types";

const SECRET =
  "test-only-persistent-audit-secret-at-least-32-bytes";

const RECORDED_AT =
  "2026-12-29T20:00:00.000Z";

const event: ActionAuditEvent = {
  eventId: "audit-event-001",
  actionId: "action-001",
  eventType: "ACTION_STARTED",
  actorType: "RESIDENT",
  actorReference: "resident-001",
  occurredAt: "2026-12-29T19:59:00.000Z",
  reason: "Resident started the action",
  metadata: {
    source: "test",
    attempt: 1
  }
};

function createRecord(
  overrides: Record<string, unknown> = {}
) {
  const hash = createHmac("sha256", SECRET)
    .update(JSON.stringify({
      event,
      sequence: 1,
      previousHash: "GENESIS",
      recordedAt: RECORDED_AT
    }))
    .digest("hex");

  return {
    id: "database-id-001",
    eventId: event.eventId,
    actionId: event.actionId,
    sequence: 1,
    eventType: event.eventType,
    actorType: event.actorType,
    actorId: event.actorReference ?? null,
    previousStatus: null,
    newStatus: null,
    occurredAt: new Date(event.occurredAt),
    reason: event.reason ?? null,
    metadata: event.metadata,
    eventPayload: JSON.stringify(event),
    previousHash: "GENESIS",
    hash,
    createdAt: new Date(RECORDED_AT),
    ...overrides
  };
}

function createRepository(record: ReturnType<typeof createRecord>) {
  const prisma = {
    actionAuditEvent: {
      findMany: vi.fn().mockResolvedValue([record])
    }
  } as unknown as PrismaClient;

  return new ActionAuditRepository(prisma, {
    hmacSecret: SECRET,
    maxRecordsPerAction: 100
  });
}

describe("ActionAuditRepository.verifyChainDetailed", () => {
  it("returns a successful structured verification report", async () => {
    const findMany = vi.fn().mockResolvedValue([
      createRecord()
    ]);

    const prisma = {
      actionAuditEvent: { findMany }
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100
    });

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(true);
    expect(report.totalRecords).toBe(1);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(report.verifiedRecords).toBe(1);
    expect(report.failedSequence).toBeUndefined();
    expect(report.failureCategory).toBeUndefined();
    expect(report.error).toBeUndefined();
    expect(Number.isFinite(Date.parse(report.verifiedAt))).toBe(true);
  });

  it("accepts an empty audit chain", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      actionAuditEvent: { findMany }
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100
    });

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(true);
    expect(report.totalRecords).toBe(0);
    expect(report.verifiedRecords).toBe(0);
    expect(report.failureCategory).toBeUndefined();
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("reports database read failures", async () => {
    const findMany = vi.fn().mockRejectedValue(
      new Error("Simulated database failure")
    );
    const prisma = {
      actionAuditEvent: { findMany }
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100
    });

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(false);
    expect(report.totalRecords).toBe(0);
    expect(report.verifiedRecords).toBe(0);
    expect(report.failureCategory).toBe("DATABASE_READ_FAILURE");
    expect(report.error).toContain("Unable to retrieve audit records");
    expect(report.error).not.toContain("Simulated database failure");
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an empty chain from a database outage", async () => {
    const findMany = vi.fn()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("Database unavailable"));

    const prisma = {
      actionAuditEvent: { findMany }
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100
    });

    const empty = await repository.verifyChainDetailed();
    const unavailable = await repository.verifyChainDetailed();

    expect(empty.valid).toBe(true);
    expect(empty.totalRecords).toBe(0);
    expect(empty.verifiedRecords).toBe(0);

    expect(unavailable.valid).toBe(false);
    expect(unavailable.failureCategory).toBe("DATABASE_READ_FAILURE");
    expect(unavailable.verifiedRecords).toBe(0);
    expect(unavailable.error).toBe(
      "Unable to retrieve audit records for integrity verification"
    );

    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it("rejects inconsistencies across mandatory database columns", async () => {
    const tamperedColumns = [
      { eventId: "tampered-event-id" },
      { actionId: "tampered-action-id" },
      { eventType: "TAMPERED_EVENT" },
      { actorType: "TAMPERED_ACTOR" },
      { occurredAt: new Date("2099-01-01T00:00:00.000Z") }
    ];

    for (const override of tamperedColumns) {
      const repository = createRepository(
        createRecord(override)
      );

      const report = await repository.verifyChainDetailed();

      expect(report.valid).toBe(false);
      expect(report.verifiedRecords).toBe(0);
      expect(report.error).toContain("database columns");
    }
  });

  it("rejects unexpected optional database column values", async () => {
    const tamperedColumns = [
      { actorId: "unexpected-actor-reference" },
      { previousStatus: "UNEXPECTED_PREVIOUS_STATUS" },
      { newStatus: "UNEXPECTED_NEW_STATUS" }
    ];

    for (const override of tamperedColumns) {
      const repository = createRepository(
        createRecord(override)
      );

      const report = await repository.verifyChainDetailed();

      expect(report.valid).toBe(false);
      expect(report.verifiedRecords).toBe(0);
      expect(report.error).toContain("database columns");
    }
  });

  it("does not accept an invalid database timestamp", async () => {
    const repository = createRepository(
      createRecord({
        occurredAt: new Date("invalid")
      })
    );

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(false);
    expect(report.verifiedRecords).toBe(0);
  });

  it("classifies database column tampering", async () => {
    const repository = createRepository(
      createRecord({ actorId: "tampered-actor" })
    );

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(false);
    expect(report.totalRecords).toBe(1);
    expect(report.verifiedRecords).toBe(0);
    expect(report.failedSequence).toBe(1);
    expect(report.failureCategory).toBe("DATABASE_COLUMN_MISMATCH");
    expect(report.error).toContain("database columns");
    expect(report.error).toContain("actorId");
  });

  it("classifies missing preserved event payloads", async () => {
    const repository = createRepository(
      createRecord({ eventPayload: null })
    );
    const report = await repository.verifyChainDetailed();
    expect(report.failureCategory).toBe("MISSING_EVENT_PAYLOAD");
    expect(report.failedSequence).toBe(1);
  });

  it("classifies sequence and hash-linkage failures", async () => {
    const repository = createRepository(
      createRecord({ sequence: 2 })
    );
    const report = await repository.verifyChainDetailed();
    expect(report.failureCategory).toBe("SEQUENCE_OR_LINKAGE");
    expect(report.failedSequence).toBe(2);
  });

  it("classifies invalid event payload structures", async () => {
    const repository = createRepository(
      createRecord({ eventPayload: JSON.stringify([]) })
    );
    const report = await repository.verifyChainDetailed();
    expect(report.failureCategory).toBe(
      "INVALID_EVENT_PAYLOAD_STRUCTURE"
    );
  });

  it("rejects malformed audit event fields", async () => {
    const invalidEvents: Record<string, unknown>[] = [
      { ...event, eventId: "" },
      { ...event, actionId: 42 },
      { ...event, eventType: "UNKNOWN_EVENT" },
      { ...event, actorType: "UNKNOWN_ACTOR" },
      { ...event, previousStatus: "UNKNOWN_STATUS" },
      { ...event, newStatus: null },
      { ...event, occurredAt: "not-a-date" },
      { ...event, actorReference: 42 },
      { ...event, reason: "" },
      { ...event, metadata: [] },
      { ...event, metadata: { nested: { invalid: true } } }
    ];

    for (const invalidEvent of invalidEvents) {
      const repository = createRepository(
        createRecord({
          eventPayload: JSON.stringify(invalidEvent)
        })
      );

      const report = await repository.verifyChainDetailed();

      expect(report.valid).toBe(false);
      expect(report.failureCategory).toBe(
        "INVALID_EVENT_PAYLOAD_STRUCTURE"
      );
      expect(report.failedSequence).toBe(1);
    }
  });

  it("classifies HMAC integrity failures", async () => {
    const repository = createRepository(
      createRecord({ hash: "0".repeat(64) })
    );
    const report = await repository.verifyChainDetailed();
    expect(report.failureCategory).toBe("HMAC_INTEGRITY_FAILURE");
    expect(report.failedSequence).toBe(1);
  });

  it("classifies malformed preserved event payloads", async () => {
    const repository = createRepository(
      createRecord({ eventPayload: "{invalid-json" })
    );

    const report = await repository.verifyChainDetailed();

    expect(report.valid).toBe(false);
    expect(report.failureCategory).toBe(
      "INVALID_EVENT_PAYLOAD_JSON"
    );
    expect(report.failedSequence).toBe(1);
  });
});

describe("ActionAuditRepository.verifyChain", () => {
  it("preserves database read error propagation", async () => {
    const databaseError = new Error(
      "Simulated legacy database failure"
    );

    const prisma = {
      actionAuditEvent: {
        findMany: vi.fn().mockRejectedValue(databaseError)
      }
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100
    });

    await expect(repository.verifyChain()).rejects.toBe(
      databaseError
    );
  });

  it("accepts an untampered audit record", async () => {
    const repository = createRepository(createRecord());

    await expect(repository.verifyChain()).resolves.toEqual({
      valid: true,
      verifiedRecords: 1
    });
  });

  it("detects an altered actor database column", async () => {
    const repository = createRepository(
      createRecord({ actorId: "attacker-001" })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.failedSequence).toBe(1);
    expect(result.error).toContain(
      "database columns do not match"
    );
    expect(result.error).toContain("actorId");
  });

  it("detects an altered event type database column", async () => {
    const repository = createRepository(
      createRecord({ eventType: "ACTION_DISMISSED" })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.error).toContain(
      "database columns do not match"
    );
    expect(result.error).toContain("eventType");
  });

  it("detects altered metadata in the database", async () => {
    const repository = createRepository(
      createRecord({
        metadata: {
          source: "tampered",
          attempt: 1
        }
      })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.error).toContain(
      "database columns do not match"
    );
    expect(result.error).toContain("metadata");
  });

  it("rejects malformed event payload JSON", async () => {
    const repository = createRepository(
      createRecord({ eventPayload: "{invalid-json" })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.error).toBe(
      "Audit event payload is not valid JSON"
    );
  });

  it("rejects legacy records without a preserved payload", async () => {
    const repository = createRepository(
      createRecord({ eventPayload: null })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.error).toContain(
      "Legacy audit record has no preserved event payload"
    );
  });

  it("detects an altered HMAC hash", async () => {
    const repository = createRepository(
      createRecord({ hash: "0".repeat(64) })
    );

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.error).toBe(
      "Audit record integrity verification failed"
    );
  });
});


function createChainedRecord(
  sequence: number,
  previousHash: string,
  suffix: string
) {
  const recordedAt = new Date(
    Date.parse(RECORDED_AT) + sequence * 1000
  ).toISOString();

  const chainedEvent: ActionAuditEvent = {
    ...event,
    eventId: `audit-event-${suffix}`,
    actionId: `action-${suffix}`,
    occurredAt: new Date(
      Date.parse(event.occurredAt) + sequence * 1000
    ).toISOString(),
    metadata: {
      source: "chain-test",
      attempt: sequence
    }
  };

  const hash = createHmac("sha256", SECRET)
    .update(JSON.stringify({
      event: chainedEvent,
      sequence,
      previousHash,
      recordedAt
    }))
    .digest("hex");

  return {
    id: `database-id-${suffix}`,
    eventId: chainedEvent.eventId,
    actionId: chainedEvent.actionId,
    sequence,
    eventType: chainedEvent.eventType,
    actorType: chainedEvent.actorType,
    actorId: chainedEvent.actorReference ?? null,
    previousStatus: null,
    newStatus: null,
    occurredAt: new Date(chainedEvent.occurredAt),
    reason: chainedEvent.reason ?? null,
    metadata: chainedEvent.metadata,
    eventPayload: JSON.stringify(chainedEvent),
    previousHash,
    hash,
    createdAt: new Date(recordedAt)
  };
}

function createRepositoryWithRecords(
  records: ReturnType<typeof createChainedRecord>[]
) {
  const prisma = {
    actionAuditEvent: {
      findMany: vi.fn().mockResolvedValue(records)
    }
  } as unknown as PrismaClient;

  return new ActionAuditRepository(prisma, {
    hmacSecret: SECRET,
    maxRecordsPerAction: 100
  });
}

describe("ActionAuditRepository multi-record chain verification", () => {
  it("accepts a valid three-record audit chain", async () => {
    const first = createChainedRecord(1, "GENESIS", "chain-001");
    const second = createChainedRecord(2, first.hash, "chain-002");
    const third = createChainedRecord(3, second.hash, "chain-003");

    const repository = createRepositoryWithRecords([
      first,
      second,
      third
    ]);

    await expect(repository.verifyChain()).resolves.toEqual({
      valid: true,
      verifiedRecords: 3
    });
  });

  it("rejects a skipped sequence number", async () => {
    const first = createChainedRecord(1, "GENESIS", "gap-001");
    const second = createChainedRecord(3, first.hash, "gap-003");

    const repository = createRepositoryWithRecords([
      first,
      second
    ]);

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.verifiedRecords).toBe(1);
    expect(result.failedSequence).toBe(3);
    expect(result.error).toBe(
      "Audit sequence or hash linkage mismatch"
    );
  });

  it("rejects a broken previous-hash link", async () => {
    const first = createChainedRecord(1, "GENESIS", "link-001");
    const second = createChainedRecord(
      2,
      "BROKEN-PREVIOUS-HASH",
      "link-002"
    );

    const repository = createRepositoryWithRecords([
      first,
      second
    ]);

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.verifiedRecords).toBe(1);
    expect(result.failedSequence).toBe(2);
    expect(result.error).toBe(
      "Audit sequence or hash linkage mismatch"
    );
  });

  it("detects tampering with an earlier record in the chain", async () => {
    const first = createChainedRecord(1, "GENESIS", "tamper-001");
    const second = createChainedRecord(2, first.hash, "tamper-002");

    const tamperedFirst = {
      ...first,
      hash: "0".repeat(64)
    };

    const repository = createRepositoryWithRecords([
      tamperedFirst,
      second
    ]);

    const result = await repository.verifyChain();

    expect(result.valid).toBe(false);
    expect(result.verifiedRecords).toBe(0);
    expect(result.failedSequence).toBe(1);
    expect(result.error).toBe(
      "Audit record integrity verification failed"
    );
  });
});


function createSerializationConflict() {
  return new Prisma.PrismaClientKnownRequestError(
    "Transaction failed due to a write conflict or deadlock",
    {
      code: "P2034",
      clientVersion: "6.12.0"
    }
  );
}

describe("ActionAuditRepository.append retry behavior", () => {
  const persistedRecord = {
    event,
    sequence: 1,
    previousHash: "GENESIS",
    eventHash: "test-event-hash",
    recordedAt: RECORDED_AT
  };

  it("retries a serialization conflict and succeeds", async () => {
    const conflict = createSerializationConflict();

    const transaction = vi.fn()
      .mockRejectedValueOnce(conflict)
      .mockResolvedValueOnce(persistedRecord);

    const prisma = {
      $transaction: transaction
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100,
      maxTransactionRetries: 3
    });

    const result = await repository.append(
      event,
      new Date(RECORDED_AT)
    );

    expect(result).toEqual(persistedRecord);
    expect(transaction).toHaveBeenCalledTimes(2);

    for (const call of transaction.mock.calls) {
      expect(call[1]).toEqual({
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable
      });
    }
  });

  it("does not retry a non-retryable database error", async () => {
    const failure = new Error("Database unavailable");

    const transaction = vi.fn()
      .mockRejectedValue(failure);

    const prisma = {
      $transaction: transaction
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100,
      maxTransactionRetries: 3
    });

    await expect(
      repository.append(event, new Date(RECORDED_AT))
    ).rejects.toBe(failure);

    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("stops after the configured number of retries", async () => {
    const conflict = createSerializationConflict();

    const transaction = vi.fn()
      .mockRejectedValue(conflict);

    const prisma = {
      $transaction: transaction
    } as unknown as PrismaClient;

    const repository = new ActionAuditRepository(prisma, {
      hmacSecret: SECRET,
      maxRecordsPerAction: 100,
      maxTransactionRetries: 2
    });

    await expect(
      repository.append(event, new Date(RECORDED_AT))
    ).rejects.toBe(conflict);

    expect(transaction).toHaveBeenCalledTimes(3);

    for (const call of transaction.mock.calls) {
      expect(call[1]).toEqual({
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable
      });
    }
  });
});
