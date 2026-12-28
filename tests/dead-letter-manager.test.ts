
import { describe, expect, it, vi } from "vitest";

import {
  DeadLetterManager,
  DeadLetterManagerError,
} from "../src/services/dead-letter-manager.js";

import type {
  DeadLetterRepository,
  DeadLetterAuditWriter,
  DeadLetterQueueAdapter,
} from "../src/services/dead-letter-manager.js";

import type {
  DeadLetterRecord,
} from "../src/services/dead-letter-manager.js";

function createDeadLetter(
  overrides: Partial<DeadLetterRecord> = {},
): DeadLetterRecord {
  return {
    deadLetterId: "dead-letter-001",
    jobId: "job-001",
    queueName: "resident-notifications",
    status: "quarantined",
    attempts: 3,
    maximumAttempts: 5,
    failureCode: "DELIVERY_FAILED",
    failureMessage: "Notification delivery failed.",
    createdAt: "2026-12-24T12:00:00.000Z",
    updatedAt: "2026-12-24T12:00:00.000Z",
    version: 1,
    ...overrides,
  } as DeadLetterRecord;
}

function createRepository(
  initial: DeadLetterRecord[] = [],
): DeadLetterRepository {
  const records = new Map(
    initial.map((record) => [
      record.deadLetterId,
      record,
    ]),
  );

  return {
    async create(record) {
      if (records.has(record.deadLetterId)) {
        throw new Error("Duplicate dead-letter identifier");
      }

      records.set(record.deadLetterId, record);
      return record;
    },

    async findById(deadLetterId) {
      return records.get(deadLetterId) ?? null;
    },

    async update(input) {
      const current = records.get(input.deadLetterId);

      if (
        !current ||
        current.version !== input.expectedVersion
      ) {
        return null;
      }

      const updated = {
        ...current,
        ...input.changes,
        version: current.version + 1,
      };

      records.set(input.deadLetterId, updated);
      return updated;
    },

    async list() {
      return [...records.values()];
    },
  } as DeadLetterRepository;
}

function createAuditWriter(): DeadLetterAuditWriter {
  return {
    write: vi.fn(async () => undefined),
  };
}

function createQueueAdapter(): DeadLetterQueueAdapter {
  return {
    enqueue: vi.fn(async () => undefined),
  };
}

function createService(
  repository: DeadLetterRepository,
  auditWriter: DeadLetterAuditWriter,
  queueAdapter: DeadLetterQueueAdapter,
) {
  return new DeadLetterManager({
    repository,
    auditWriter,
    queueAdapter,
    idGenerator: () => "generated-dead-letter-id",
    clock: () => new Date("2026-12-24T12:00:00.000Z"),
  });
}

const oversightActor = {
  actorId: "oversight-001",
  role: "oversight",
};

const systemActor = {
  actorId: "system-001",
  role: "system",
};

describe("DeadLetterManager", () => {
  it("quarantines a failed job", async () => {
    const repository = createRepository();
    const auditWriter = createAuditWriter();
    const queueAdapter = createQueueAdapter();

    const service = createService(
      repository,
      auditWriter,
      queueAdapter,
    );

    const result = await service.quarantine(
      {
        jobId: "job-001",
        queueName: "resident-notifications",
        failureCode: "DELIVERY_FAILED",
        failureMessage: "Notification delivery failed.",
        attempts: 3,
        maximumAttempts: 5,
      },
      systemActor,
    );

    expect(result.status).toBe("quarantined");
    expect(result.jobId).toBe("job-001");
    expect(auditWriter.write).toHaveBeenCalled();
  });

  it("rejects unauthorized users from scheduling retries", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    await expect(
      service.scheduleRetry(
        {
          deadLetterId: record.deadLetterId,
          expectedVersion: 1,
        },
        {
          actorId: "resident-001",
          role: "resident",
        },
      ),
    ).rejects.toBeInstanceOf(DeadLetterManagerError);
  });

  it("schedules an authorized retry", async () => {
    const record = createDeadLetter();

    const repository = createRepository([record]);
    const auditWriter = createAuditWriter();

    const service = createService(
      repository,
      auditWriter,
      createQueueAdapter(),
    );

    const result = await service.scheduleRetry(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
      },
      oversightActor,
    );

    expect(result.status).toBe("retry_scheduled");
    expect(result.version).toBe(2);
    expect(auditWriter.write).toHaveBeenCalled();
  });

  it("rejects a retry when the record version is stale", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    await expect(
      service.scheduleRetry(
        {
          deadLetterId: record.deadLetterId,
          expectedVersion: 99,
        },
        oversightActor,
      ),
    ).rejects.toBeInstanceOf(DeadLetterManagerError);
  });

  it("starts a scheduled retry through the queue adapter", async () => {
    const record = createDeadLetter({
      status: "retry_scheduled",
    });

    const queueAdapter = createQueueAdapter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      queueAdapter,
    );

    const result = await service.startRetry(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
      },
      systemActor,
    );

    expect(result.status).toBe("retrying");
    expect(queueAdapter.enqueue).toHaveBeenCalledTimes(1);
  });

  it("resolves a dead-letter record", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    const result = await service.resolve(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
        resolutionNote: "Delivery issue corrected.",
      },
      oversightActor,
    );

    expect(result.status).toBe("resolved");
  });

  it("discards a dead-letter record with an authorized actor", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    const result = await service.discard(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
        reason: "Duplicate job confirmed.",
      },
      oversightActor,
    );

    expect(result.status).toBe("discarded");
  });

  it("rejects retry attempts after the maximum attempt count", async () => {
    const record = createDeadLetter({
      attempts: 5,
      maximumAttempts: 5,
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    await expect(
      service.scheduleRetry(
        {
          deadLetterId: record.deadLetterId,
          expectedVersion: 1,
        },
        oversightActor,
      ),
    ).rejects.toBeInstanceOf(DeadLetterManagerError);
  });

  it("does not mutate the original dead-letter record", async () => {
    const record = createDeadLetter();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    await service.resolve(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
        resolutionNote: "Resolved after investigation.",
      },
      oversightActor,
    );

    expect(record).toEqual(original);
  });

  it("records an audit event when a record is resolved", async () => {
    const record = createDeadLetter();
    const auditWriter = createAuditWriter();

    const service = createService(
      createRepository([record]),
      auditWriter,
      createQueueAdapter(),
    );

    await service.resolve(
      {
        deadLetterId: record.deadLetterId,
        expectedVersion: 1,
        resolutionNote: "Resolved after investigation.",
      },
      oversightActor,
    );

    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });
});
