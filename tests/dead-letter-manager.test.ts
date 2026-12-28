
import { describe, expect, it, vi } from "vitest";

import {
  DeadLetterManager,
  DeadLetterManagerError,
} from "../src/services/dead-letter-manager.js";

import type {
  DeadLetterRepository,
  DeadLetterAuditWriter,
  DeadLetterQueueAdapter,
  DeadLetterRecord,
  DeadLetterActor,
} from "../src/services/dead-letter-manager.js";

function createDeadLetter(
  overrides: Partial<DeadLetterRecord> = {},
): DeadLetterRecord {
  return {
    deadLetterId: "dead-letter-001",
    jobId: "job-001",
    queueName: "resident-notifications",
    jobType: "resident-notification",
    residentId: "resident-001",
    payloadReference: "payload://job-001",
    status: "QUARANTINED",
    failureCategory: "INTEGRATION",
    failureCode: "DELIVERY_FAILED",
    failureMessage: "Notification delivery failed.",
    attemptCount: 3,
    maximumAttempts: 5,
    firstFailedAt: "2026-12-24T11:00:00.000Z",
    lastFailedAt: "2026-12-24T12:00:00.000Z",
    nextRetryAt: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    version: 1,
    ...overrides,
  };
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

  let repository: DeadLetterRepository;

  repository = {
    async create(record) {
      if (records.has(record.deadLetterId)) {
        throw new Error("Duplicate dead-letter identifier");
      }

      records.set(record.deadLetterId, { ...record });
    },

    async findById(deadLetterId) {
      const record = records.get(deadLetterId);
      return record ? { ...record } : null;
    },

    async update(id, expectedVersion, record) {
      const current = records.get(id);

      if (
        !current ||
        current.version !== expectedVersion
      ) {
        return false;
      }

      records.set(id, { ...record });
      return true;
    },

    async list(options) {
      return [...records.values()]
        .filter((record) =>
          options.status
            ? record.status === options.status
            : true,
        )
        .filter((record) =>
          options.queueName
            ? record.queueName === options.queueName
            : true,
        )
        .slice(options.offset, options.offset + options.limit)
        .map((record) => ({ ...record }));
    },

    async transaction(operation) {
      return operation(repository);
    },
  };

  return repository;
}

function createAuditWriter() {
  const append = vi.fn(
    async (_event: Parameters<DeadLetterAuditWriter["append"]>[0]) =>
      undefined,
  );

  return {
    append,
  } satisfies DeadLetterAuditWriter & {
    append: typeof append;
  };
}

function createQueueAdapter() {
  const scheduleRetry = vi.fn(
    async (
      _input: Parameters<
        DeadLetterQueueAdapter["scheduleRetry"]
      >[0],
    ) => undefined,
  );

  return {
    scheduleRetry,
  } satisfies DeadLetterQueueAdapter & {
    scheduleRetry: typeof scheduleRetry;
  };
}

function createService(
  repository: DeadLetterRepository,
  audit: DeadLetterAuditWriter,
  queue: DeadLetterQueueAdapter,
) {
  return new DeadLetterManager({
    repository,
    audit,
    queue,
    createId: () => "generated-dead-letter-id",
    now: () => new Date("2026-12-24T12:00:00.000Z"),
  });
}

const oversightActor: DeadLetterActor = {
  actorId: "oversight-001",
  role: "oversight",
};

const agencyAdminActor: DeadLetterActor = {
  actorId: "agency-admin-001",
  role: "agency_admin",
};

const systemActor: DeadLetterActor = {
  actorId: "system-001",
  role: "system",
};

describe("DeadLetterManager", () => {
  it("quarantines a failed job", async () => {
    const repository = createRepository();
    const audit = createAuditWriter();
    const queue = createQueueAdapter();

    const service = createService(
      repository,
      audit,
      queue,
    );

    const result = await service.quarantine(
      {
        jobId: "job-001",
        queueName: "resident-notifications",
        jobType: "resident-notification",
        residentId: "resident-001",
        payloadReference: "payload://job-001",
        failureCategory: "INTEGRATION",
        failureCode: "DELIVERY_FAILED",
        failureMessage: "Notification delivery failed.",
        attemptCount: 3,
        maximumAttempts: 5,
        firstFailedAt: "2026-12-24T11:00:00.000Z",
        lastFailedAt: "2026-12-24T12:00:00.000Z",
      },
      systemActor,
    );

    expect(result.status).toBe("QUARANTINED");
    expect(result.jobId).toBe("job-001");
    expect(result.version).toBe(1);
    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(
      await repository.findById(result.deadLetterId),
    ).toEqual(result);
  });

  it("rejects unauthorized users from scheduling retries", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    const residentActor = {
      actorId: "resident-001",
      role: "case_worker",
    } as DeadLetterActor;

    await expect(
      service.scheduleRetry(
        record.deadLetterId,
        residentActor,
        1,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("schedules an authorized retry", async () => {
    const record = createDeadLetter();

    const repository = createRepository([record]);
    const audit = createAuditWriter();

    const service = createService(
      repository,
      audit,
      createQueueAdapter(),
    );

    const result = await service.scheduleRetry(
      record.deadLetterId,
      agencyAdminActor,
      1,
    );

    expect(result.status).toBe("RETRY_SCHEDULED");
    expect(result.version).toBe(2);
    expect(result.nextRetryAt).toBe(
      "2026-12-24T12:05:00.000Z",
    );
    expect(audit.append).toHaveBeenCalledTimes(1);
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
        record.deadLetterId,
        agencyAdminActor,
        99,
      ),
    ).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
  });

  it("starts a scheduled retry through the queue adapter", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      nextRetryAt: "2026-12-24T11:59:00.000Z",
    });

    const queue = createQueueAdapter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      queue,
    );

    const result = await service.startRetry(
      record.deadLetterId,
      systemActor,
      1,
    );

    expect(result.status).toBe("RETRYING");
    expect(result.attemptCount).toBe(4);
    expect(result.version).toBe(2);
    expect(queue.scheduleRetry).toHaveBeenCalledTimes(1);
    expect(queue.scheduleRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: record.jobId,
        queueName: record.queueName,
        jobType: record.jobType,
        payloadReference: record.payloadReference,
        idempotencyKey: "dead-letter-001:4",
      }),
    );
  });

  it("resolves a dead-letter record", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    const result = await service.resolve(
      record.deadLetterId,
      oversightActor,
      1,
      "Delivery issue corrected.",
    );

    expect(result.status).toBe("RESOLVED");
    expect(result.resolvedBy).toBe(oversightActor.actorId);
    expect(result.resolutionNote).toBe(
      "Delivery issue corrected.",
    );
    expect(result.resolvedAt).toBe(
      "2026-12-24T12:00:00.000Z",
    );
    expect(result.version).toBe(2);
  });

  it("discards a dead-letter record with an authorized actor", async () => {
    const record = createDeadLetter();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    const result = await service.discard(
      record.deadLetterId,
      oversightActor,
      1,
      "Duplicate job confirmed.",
    );

    expect(result.status).toBe("DISCARDED");
    expect(result.resolutionNote).toBe(
      "Duplicate job confirmed.",
    );
    expect(result.version).toBe(2);
  });

  it("rejects retry attempts after the maximum attempt count", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      attemptCount: 5,
      maximumAttempts: 5,
      nextRetryAt: "2026-12-24T11:59:00.000Z",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
      createQueueAdapter(),
    );

    await expect(
      service.startRetry(
        record.deadLetterId,
        systemActor,
        1,
      ),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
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
      record.deadLetterId,
      oversightActor,
      1,
      "Resolved after investigation.",
    );

    expect(record).toEqual(original);
  });

  it("records an audit event when a record is resolved", async () => {
    const record = createDeadLetter();
    const audit = createAuditWriter();

    const service = createService(
      createRepository([record]),
      audit,
      createQueueAdapter(),
    );

    await service.resolve(
      record.deadLetterId,
      oversightActor,
      1,
      "Resolved after investigation.",
    );

    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        deadLetterId: record.deadLetterId,
        eventType: "DEAD_LETTER_RESOLVED",
        actorId: oversightActor.actorId,
      }),
    );
  });
});
