import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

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

describe("ActionAuditRepository.verifyChain", () => {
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
