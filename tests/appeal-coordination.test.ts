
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
  AppealRecord,
} from "../src/contracts/appeal.js";

function createAppealRecord(
  overrides: Partial<AppealRecord> = {},
): AppealRecord {
  return {
    appealId: "appeal-001",
    residentId: "resident-001",
    caseId: "case-001",
    status: "submitted",
    reason: "Request for administrative review",
    createdAt: "2026-12-24T12:00:00.000Z",
    updatedAt: "2026-12-24T12:00:00.000Z",
    version: 1,
    ...overrides,
  } as AppealRecord;
}

function createRepository(
  initial: AppealRecord[] = [],
): AppealRepository {
  const records = new Map(
    initial.map((record) => [record.appealId, record]),
  );

  return {
    async create(record) {
      if (records.has(record.appealId)) {
        throw new Error("Duplicate appeal identifier");
      }

      records.set(record.appealId, record);
      return record;
    },

    async findById(appealId) {
      return records.get(appealId) ?? null;
    },

    async findByResident(residentId) {
      return [...records.values()].filter(
        (record) => record.residentId === residentId,
      );
    },

    async update(input) {
      const current = records.get(input.appealId);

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

      records.set(input.appealId, updated);
      return updated;
    },
  } as AppealRepository;
}

function createAuditWriter(): AppealAuditWriter {
  return {
    write: vi.fn(async () => undefined),
  };
}

function createService(
  repository: AppealRepository,
  auditWriter: AppealAuditWriter,
) {
  return new AppealCoordinationService({
    repository,
    auditWriter,
    idGenerator: () => "generated-appeal-id",
    clock: () => new Date("2026-12-24T12:00:00.000Z"),
  });
}

const residentActor = {
  actorId: "resident-001",
  role: "resident",
  residentId: "resident-001",
};

const caseWorkerActor = {
  actorId: "worker-001",
  role: "case_worker",
  residentId: "resident-001",
};

describe("AppealCoordinationService", () => {
  it("creates an appeal for the resident", async () => {
    const repository = createRepository();
    const auditWriter = createAuditWriter();
    const service = createService(repository, auditWriter);

    const result = await service.createAppeal(
      {
        residentId: "resident-001",
        caseId: "case-001",
        reason: "Request for administrative review",
      },
      residentActor,
    );

    expect(result.residentId).toBe("resident-001");
    expect(result.caseId).toBe("case-001");
    expect(result.version).toBe(1);
    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("rejects a resident creating an appeal for another resident", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    await expect(
      service.createAppeal(
        {
          residentId: "resident-002",
          caseId: "case-002",
          reason: "Request for administrative review",
        },
        residentActor,
      ),
    ).rejects.toBeInstanceOf(AppealCoordinationError);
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

    expect(result?.appealId).toBe(record.appealId);
  });

  it("rejects access to another resident's appeal", async () => {
    const record = createAppealRecord({
      residentId: "resident-002",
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
    ).rejects.toBeInstanceOf(AppealCoordinationError);
  });

  it("allows an authorized case worker to retrieve an assigned appeal", async () => {
    const record = createAppealRecord();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getAppeal(
      record.appealId,
      caseWorkerActor,
    );

    expect(result?.residentId).toBe("resident-001");
  });

  it("rejects a stale appeal update", async () => {
    const record = createAppealRecord();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.updateAppeal(
        {
          appealId: record.appealId,
          expectedVersion: 99,
          status: "under_review",
        },
        caseWorkerActor,
      ),
    ).rejects.toBeInstanceOf(AppealCoordinationError);
  });

  it("records appeal creation in the audit writer", async () => {
    const auditWriter = createAuditWriter();

    const service = createService(
      createRepository(),
      auditWriter,
    );

    await service.createAppeal(
      {
        residentId: "resident-001",
        caseId: "case-001",
        reason: "Request for administrative review",
      },
      residentActor,
    );

    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("does not mutate the original appeal record", async () => {
    const record = createAppealRecord();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await service.updateAppeal(
      {
        appealId: record.appealId,
        expectedVersion: 1,
        status: "under_review",
      },
      caseWorkerActor,
    );

    expect(record).toEqual(original);
  });

  it("rejects an invalid appeal status transition", async () => {
    const record = createAppealRecord({
      status: "closed",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.updateAppeal(
        {
          appealId: record.appealId,
          expectedVersion: 1,
          status: "submitted",
        },
        caseWorkerActor,
      ),
    ).rejects.toBeInstanceOf(AppealCoordinationError);
  });

  it("keeps the appeal record available when no repository record exists", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    const result = await service.getAppeal(
      "missing-appeal",
      residentActor,
    );

    expect(result).toBeNull();
  });
});
