import { describe, expect, it, vi } from "vitest";

import {
  AppealCoordinationService,
  AppealCoordinationError,
} from "../src/services/appeal-coordination.js";

import type {
  AppealRepository,
  AppealAuditWriter,
} from "../src/services/appeal-coordination.js";

import type {
  AppealActor,
  AppealRecord,
  CreateAppealRequest,
} from "../src/contracts/appeal.js";

const residentId = "11111111-1111-4111-8111-111111111111";
const otherResidentId = "22222222-2222-4222-8222-222222222222";
const workerId = "33333333-3333-4333-8333-333333333333";
const appealId = "44444444-4444-4444-8444-444444444444";

const fixedNow = "2026-12-24T12:00:00.000Z";

function createAppealRecord(
  overrides: Partial<AppealRecord> = {},
): AppealRecord {
  return {
    appealId,
    residentId,
    program: "SNAP",
    appealType: "BENEFIT_DENIAL",
    relatedCaseId: null,
    relatedDecisionId: null,
    agencyReference: null,
    status: "SUBMITTED",
    priority: "NORMAL",
    title: "Request for administrative review",
    residentStatement: "I disagree with the benefit determination.",
    requestedOutcome: "Review and correct the determination.",
    submissionChannel: "ONLINE",
    submittedAt: fixedNow,
    acknowledgedAt: null,
    responseDueAt: "2027-01-23T12:00:00.000Z",
    hearingAt: null,
    decisionIssuedAt: null,
    outcome: "PENDING",
    decisionSummary: null,
    assignedActorId: null,
    createdAt: fixedNow,
    updatedAt: fixedNow,
    closedAt: null,
    version: 1,
    ...overrides,
  };
}

function createRepository(
  initial: AppealRecord[] = [],
): AppealRepository {
  const records = new Map(
    initial.map((record) => [record.appealId, { ...record }]),
  );

  const evidence = new Map<string, Awaited<
    ReturnType<AppealRepository["findEvidence"]>
  >>();

  let repository: AppealRepository;

  repository = {
    async create(record) {
      if (records.has(record.appealId)) {
        throw new Error("Duplicate appeal identifier");
      }

      records.set(record.appealId, { ...record });
    },

    async findById(id) {
      const record = records.get(id);
      return record ? { ...record } : null;
    },

    async findByResident(requestedResidentId, options) {
      const matching = [...records.values()].filter(
        (record) => record.residentId === requestedResidentId,
      );

      const offset = options?.offset ?? 0;
      const limit = options?.limit;

      return matching
        .slice(offset, limit === undefined ? undefined : offset + limit)
        .map((record) => ({ ...record }));
    },

    async update(id, expectedVersion, updatedRecord) {
      const current = records.get(id);

      if (!current || current.version !== expectedVersion) {
        return false;
      }

      records.set(id, { ...updatedRecord });
      return true;
    },

    async addEvidence(item) {
      const existing = evidence.get(item.appealId) ?? [];
      evidence.set(item.appealId, [...existing, item]);
    },

    async findEvidence(id) {
      return [...(evidence.get(id) ?? [])];
    },

    async transaction(operation) {
      return operation(repository);
    },
  };

  return repository;
}

function createAuditWriter(): AppealAuditWriter {
  return {
    append: vi.fn(async () => undefined),
  };
}

function createService(
  repository: AppealRepository,
  audit: AppealAuditWriter,
) {
  let nextId = 0;

  return new AppealCoordinationService({
    repository,
    audit,
    clock: {
      now: () => new Date(fixedNow),
    },
    ids: {
      next: () => {
        nextId += 1;
        return `55555555-5555-4555-8555-${String(nextId).padStart(12, "0")}`;
      },
    },
  });
}

const residentActor: AppealActor = {
  actorId: residentId,
  actorType: "RESIDENT",
  residentId,
};

const otherResidentActor: AppealActor = {
  actorId: otherResidentId,
  actorType: "RESIDENT",
  residentId: otherResidentId,
};

const caseWorkerActor: AppealActor = {
  actorId: workerId,
  actorType: "CASE_WORKER",
  residentId: null,
};

const createRequest: CreateAppealRequest = {
  program: "SNAP",
  appealType: "BENEFIT_DENIAL",
  title: "Request for administrative review",
  residentStatement: "I disagree with the benefit determination.",
  requestedOutcome: "Review and correct the determination.",
  submissionChannel: "ONLINE",
};

describe("AppealCoordinationService", () => {
  it("creates an appeal for the resident", async () => {
    const repository = createRepository();
    const audit = createAuditWriter();
    const service = createService(repository, audit);

    const result = await service.createAppeal(
      residentId,
      residentActor,
      createRequest,
    );

    expect(result.residentId).toBe(residentId);
    expect(result.program).toBe("SNAP");
    expect(result.status).toBe("DRAFT");
    expect(result.version).toBe(1);
    expect(audit.append).toHaveBeenCalledTimes(1);
  });

  it("rejects a resident creating an appeal for another resident", async () => {
    const repository = createRepository();
    const service = createService(
      repository,
      createAuditWriter(),
    );

    await expect(
      service.createAppeal(
        otherResidentId,
        residentActor,
        createRequest,
      ),
    ).rejects.toMatchObject({
      name: "AppealCoordinationError",
      code: "FORBIDDEN",
    });

    expect(
      await repository.findByResident(otherResidentId),
    ).toHaveLength(0);
  });

  it("allows the resident to retrieve their own appeal", async () => {
    const record = createAppealRecord();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getAppeal(
      record.appealId,
      residentActor,
    );

    expect(result.appealId).toBe(record.appealId);
    expect(result.residentId).toBe(residentId);
  });

  it("rejects access to another resident's appeal", async () => {
    const record = createAppealRecord({
      residentId: otherResidentId,
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.getAppeal(
        record.appealId,
        residentActor,
      ),
    ).rejects.toMatchObject({
      name: "AppealCoordinationError",
      code: "FORBIDDEN",
    });
  });

  it("allows a case worker to retrieve an appeal under the current staff VIEW policy", async () => {
    const record = createAppealRecord();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getAppeal(
      record.appealId,
      caseWorkerActor,
    );

    expect(result.appealId).toBe(record.appealId);
    expect(result.residentId).toBe(residentId);
  });

  it("rejects a stale appeal update", async () => {
    const record = createAppealRecord();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.updateAppeal(
        caseWorkerActor,
        {
          appealId: record.appealId,
          expectedVersion: 99,
          status: "UNDER_REVIEW",
        },
      ),
    ).rejects.toMatchObject({
      name: "AppealCoordinationError",
      code: "VERSION_CONFLICT",
    });
  });

  it("records appeal creation in the audit writer", async () => {
    const audit = createAuditWriter();

    const service = createService(
      createRepository(),
      audit,
    );

    await service.createAppeal(
      residentId,
      residentActor,
      createRequest,
    );

    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "APPEAL_CREATED",
        residentId,
        actorId: residentActor.actorId,
      }),
    );
  });

  it("does not mutate the original appeal record", async () => {
    const record = createAppealRecord();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await service.updateAppeal(
      caseWorkerActor,
      {
        appealId: record.appealId,
        expectedVersion: 1,
        status: "UNDER_REVIEW",
      },
    );

    expect(record).toEqual(original);
  });

  it("rejects an invalid appeal status transition", async () => {
    const record = createAppealRecord({
      status: "SUBMITTED",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.updateAppeal(
        caseWorkerActor,
        {
          appealId: record.appealId,
          expectedVersion: 1,
          status: "DRAFT",
        },
      ),
    ).rejects.toMatchObject({
      name: "AppealCoordinationError",
      code: "INVALID_TRANSITION",
    });
  });

  it("returns NOT_FOUND when no repository record exists", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    await expect(
      service.getAppeal(
        "66666666-6666-4666-8666-666666666666",
        residentActor,
      ),
    ).rejects.toMatchObject({
      name: "AppealCoordinationError",
      code: "NOT_FOUND",
    });
  });
});
