import { describe, expect, it, vi } from "vitest";

import {
  DeadLetterManager,
  DeadLetterManagerError,
} from "../src/services/dead-letter-manager.js";

import type {
  DeadLetterRecord,
  DeadLetterEvent,
  DeadLetterActor,
  DeadLetterRepository,
  DeadLetterAuditWriter,
  DeadLetterQueueAdapter,
} from "../src/services/dead-letter-manager.js";

const NOW = new Date("2026-12-24T12:00:00.000Z");
const NOW_ISO = NOW.toISOString();

const systemActor: DeadLetterActor = {
  actorId: "system-001",
  role: "system",
};

const agencyAdmin: DeadLetterActor = {
  actorId: "agency-admin-001",
  role: "agency_admin",
};

const platformAdmin: DeadLetterActor = {
  actorId: "platform-admin-001",
  role: "platform_admin",
};

const oversightActor: DeadLetterActor = {
  actorId: "oversight-001",
  role: "oversight",
};

const caseWorker: DeadLetterActor = {
  actorId: "case-worker-001",
  role: "case_worker",
};

function createDeadLetter(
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

function createRepository(
  initialRecords: DeadLetterRecord[] = [],
) {
  const records = new Map<string, DeadLetterRecord>(
    initialRecords.map((record) => [
      record.deadLetterId,
      { ...record },
    ]),
  );

  let repository: DeadLetterRepository;

  repository = {
    findById: vi.fn(async (id: string) => {
      return records.get(id) ?? null;
    }),

    create: vi.fn(async (record: DeadLetterRecord) => {
      records.set(record.deadLetterId, record);
    }),

    update: vi.fn(
      async (
        id: string,
        expectedVersion: number,
        updated: DeadLetterRecord,
      ) => {
        const current = records.get(id);

        if (!current || current.version !== expectedVersion) {
          return false;
        }

        records.set(id, updated);
        return true;
      },
    ),

    list: vi.fn(async (options) => {
      let result = [...records.values()];

      if (options.status) {
        result = result.filter(
          (record) => record.status === options.status,
        );
      }

      if (options.queueName) {
        result = result.filter(
          (record) => record.queueName === options.queueName,
        );
      }

      return result.slice(
        options.offset,
        options.offset + options.limit,
      );
    }),

    transaction: vi.fn(async (operation) => {
      return operation(repository);
    }),
  };

  return { repository, records };
}

function createDurableRepository(base: DeadLetterRepository) {
  type RetryIntent = Parameters<
    NonNullable<DeadLetterRepository["enqueueRetry"]>
  >[0];

  const auditEvents = vi.fn(
    async (_event: DeadLetterEvent) => undefined,
  );
  const retryIntents = vi.fn(
    async (_input: RetryIntent) => undefined,
  );

  let repository: DeadLetterRepository;

  repository = {
    findById: (id) => base.findById(id),
    create: (record) => base.create(record),
    update: (id, expectedVersion, record) =>
      base.update(id, expectedVersion, record),
    list: (options) => base.list(options),
    appendAuditEvent: auditEvents,
    enqueueRetry: retryIntents,
    transaction: vi.fn(async (operation) => operation(repository)),
  };

  return { repository, auditEvents, retryIntents };
}

function createAuditWriter(): DeadLetterAuditWriter {
  return {
    append: vi.fn(async () => undefined),
  };
}

function createQueueAdapter(): DeadLetterQueueAdapter {
  return {
    scheduleRetry: vi.fn(async () => undefined),
  };
}

function createService(
  repository: DeadLetterRepository,
  audit: DeadLetterAuditWriter = createAuditWriter(),
  queue: DeadLetterQueueAdapter = createQueueAdapter(),
) {
  let id = 0;

  const service = new DeadLetterManager({
    repository,
    audit,
    queue,
    createId: () => `generated-id-${++id}`,
    now: () => new Date(NOW),
    retryDelaySeconds: 60,
  });

  return { service, audit, queue };
}

const quarantineInput = {
  jobId: "job-001",
  queueName: "resident-notifications",
  jobType: "RESIDENT_NOTIFICATION",
  residentId: "resident-001",
  payloadReference: "payload://resident-notification/job-001",
  failureCategory: "INTEGRATION" as const,
  failureCode: "DELIVERY_FAILED",
  failureMessage: "Notification delivery failed.",
  attemptCount: 3,
  maximumAttempts: 5,
  firstFailedAt: NOW_ISO,
  lastFailedAt: NOW_ISO,
};

describe("DeadLetterManager", () => {
  it("writes quarantine audit events through the durable transaction repository", async () => {
    const { repository: baseRepository } = createRepository();
    const durable = createDurableRepository(baseRepository);
    const audit = createAuditWriter();
    const { service, queue } = createService(durable.repository, audit);

    const result = await service.quarantine(quarantineInput, systemActor);

    expect(result.status).toBe("QUARANTINED");
    expect(durable.auditEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_CREATED",
        deadLetterId: result.deadLetterId,
      }),
    );
    expect(audit.append).not.toHaveBeenCalled();
    expect(queue.scheduleRetry).not.toHaveBeenCalled();
  });

  it("quarantines a failed job and records its creation audit event", async () => {
    const { repository } = createRepository();
    const audit = createAuditWriter();
    const { service } = createService(
      repository,
      audit,
    );

    const record = await service.quarantine(
      quarantineInput,
      systemActor,
    );

    expect(record.status).toBe("QUARANTINED");
    expect(record.attemptCount).toBe(3);
    expect(record.version).toBe(1);
    expect(record.nextRetryAt).toBeNull();

    expect(repository.create).toHaveBeenCalledWith(record);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        deadLetterId: record.deadLetterId,
        eventType: "DEAD_LETTER_CREATED",
        actorId: systemActor.actorId,
      }),
    );
  });

  it("rejects quarantine requests from unauthorized actors", async () => {
    const { repository } = createRepository();
    const { service } = createService(repository);

    await expect(
      service.quarantine(quarantineInput, caseWorker),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    expect(repository.create).not.toHaveBeenCalled();
  });

  it("rejects retry scheduling by unauthorized actors", async () => {
    const record = createDeadLetter();
    const { repository } = createRepository([record]);
    const { service } = createService(repository);

    await expect(
      service.scheduleRetry(
        record.deadLetterId,
        caseWorker,
        record.version,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("schedules an authorized retry and records an audit event", async () => {
    const record = createDeadLetter();
    const { repository, records } = createRepository([record]);
    const audit = createAuditWriter();
    const { service } = createService(repository, audit);

    const result = await service.scheduleRetry(
      record.deadLetterId,
      agencyAdmin,
      record.version,
    );

    expect(result.status).toBe("RETRY_SCHEDULED");
    expect(result.nextRetryAt).toBe(
      "2026-12-24T12:01:00.000Z",
    );
    expect(result.version).toBe(2);

    expect(records.get(record.deadLetterId)).toEqual(result);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_RETRY_SCHEDULED",
        deadLetterId: record.deadLetterId,
      }),
    );
  });

  it("rejects retry scheduling when the expected version is stale", async () => {
    const record = createDeadLetter();
    const { repository } = createRepository([record]);
    const { service } = createService(repository);

    await expect(
      service.scheduleRetry(
        record.deadLetterId,
        agencyAdmin,
        99,
      ),
    ).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });

    expect(repository.update).not.toHaveBeenCalled();
  });

  it("starts a due retry and schedules the job through the queue adapter", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      nextRetryAt: "2026-12-24T11:59:00.000Z",
    });

    const { repository, records } = createRepository([record]);
    const audit = createAuditWriter();
    const queue = createQueueAdapter();

    const { service } = createService(
      repository,
      audit,
      queue,
    );

    const result = await service.startRetry(
      record.deadLetterId,
      systemActor,
      record.version,
    );

    expect(result.status).toBe("RETRYING");
    expect(result.attemptCount).toBe(4);
    expect(result.nextRetryAt).toBeNull();
    expect(result.version).toBe(2);

    expect(records.get(record.deadLetterId)).toEqual(result);

    expect(queue.scheduleRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: record.jobId,
        queueName: record.queueName,
        jobType: record.jobType,
        payloadReference: record.payloadReference,
        runAt: NOW_ISO,
        idempotencyKey: `${record.deadLetterId}:4`,
      }),
    );

    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_RETRY_STARTED",
        deadLetterId: record.deadLetterId,
      }),
    );
  });

  it("persists retry intent and audit through the durable transaction repository", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      nextRetryAt: "2026-12-24T11:59:00.000Z",
    });

    const { repository: baseRepository } = createRepository([record]);
    const durable = createDurableRepository(baseRepository);
    const audit = createAuditWriter();
    const queue = createQueueAdapter();

    const { service } = createService(
      durable.repository,
      audit,
      queue,
    );

    const result = await service.startRetry(
      record.deadLetterId,
      systemActor,
      record.version,
    );

    expect(result.status).toBe("RETRYING");
    expect(result.attemptCount).toBe(4);

    expect(durable.retryIntents).toHaveBeenCalledWith({
      deadLetterId: record.deadLetterId,
      attemptCount: 4,
      jobId: record.jobId,
      queueName: record.queueName,
      jobType: record.jobType,
      payloadReference: record.payloadReference,
      runAt: NOW_ISO,
      idempotencyKey: `${record.deadLetterId}:4`,
    });

    expect(durable.auditEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_RETRY_STARTED",
        deadLetterId: record.deadLetterId,
      }),
    );

    expect(queue.scheduleRetry).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it("rejects a retry that has not reached its scheduled time", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      nextRetryAt: "2026-12-24T12:05:00.000Z",
    });

    const { repository } = createRepository([record]);
    const { service, queue } = createService(repository);

    await expect(
      service.startRetry(
        record.deadLetterId,
        systemActor,
        record.version,
      ),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    expect(queue.scheduleRetry).not.toHaveBeenCalled();
  });

  it("rejects a retry after the maximum attempt count is reached", async () => {
    const record = createDeadLetter({
      status: "RETRY_SCHEDULED",
      attemptCount: 5,
      maximumAttempts: 5,
      nextRetryAt: "2026-12-24T11:59:00.000Z",
    });

    const { repository } = createRepository([record]);
    const { service, queue } = createService(repository);

    await expect(
      service.startRetry(
        record.deadLetterId,
        systemActor,
        record.version,
      ),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });

    expect(queue.scheduleRetry).not.toHaveBeenCalled();
  });

  it("resolves a dead-letter record and records an audit event", async () => {
    const record = createDeadLetter();
    const { repository, records } = createRepository([record]);
    const audit = createAuditWriter();
    const { service } = createService(repository, audit);

    const result = await service.resolve(
      record.deadLetterId,
      oversightActor,
      record.version,
      "Resolved after investigation.",
    );

    expect(result.status).toBe("RESOLVED");
    expect(result.resolvedAt).toBe(NOW_ISO);
    expect(result.resolvedBy).toBe(oversightActor.actorId);
    expect(result.resolutionNote).toBe(
      "Resolved after investigation.",
    );
    expect(result.version).toBe(2);

    expect(records.get(record.deadLetterId)).toEqual(result);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_RESOLVED",
        actorId: oversightActor.actorId,
      }),
    );
  });

  it("discards a dead-letter record and records an audit event", async () => {
    const record = createDeadLetter();
    const { repository } = createRepository([record]);
    const audit = createAuditWriter();
    const { service } = createService(repository, audit);

    const result = await service.discard(
      record.deadLetterId,
      oversightActor,
      record.version,
      "Discarded after review.",
    );

    expect(result.status).toBe("DISCARDED");
    expect(result.resolvedBy).toBe(oversightActor.actorId);
    expect(result.resolutionNote).toBe(
      "Discarded after review.",
    );
    expect(result.version).toBe(2);

    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "DEAD_LETTER_DISCARDED",
        actorId: oversightActor.actorId,
      }),
    );
  });

  it("does not mutate the original record when scheduling a retry", async () => {
    const original = createDeadLetter();
    const { repository } = createRepository([original]);
    const { service } = createService(repository);

    await service.scheduleRetry(
      original.deadLetterId,
      agencyAdmin,
      original.version,
    );

    expect(original.status).toBe("QUARANTINED");
    expect(original.nextRetryAt).toBeNull();
    expect(original.version).toBe(1);
  });

  it("rejects a transition that is not permitted", async () => {
    const record = createDeadLetter({
      status: "RESOLVED",
      resolvedAt: NOW_ISO,
      resolvedBy: oversightActor.actorId,
      resolutionNote: "Already resolved.",
    });

    const { repository } = createRepository([record]);
    const { service } = createService(repository);

    await expect(
      service.scheduleRetry(
        record.deadLetterId,
        agencyAdmin,
        record.version,
      ),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });
});
