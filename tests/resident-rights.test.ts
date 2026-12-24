
import { describe, expect, it, vi } from "vitest";

import {
  ResidentRightsService,
  ResidentRightsError,
} from "../src/services/resident-rights.js";

import type {
  ResidentRightsRepository,
  ResidentRightsAuditWriter,
} from "../src/services/resident-rights.js";

import type {
  ResidentRightsRecord,
} from "../src/contracts/resident-rights.js";

function createRightsRecord(
  overrides: Partial<ResidentRightsRecord> = {},
): ResidentRightsRecord {
  return {
    rightsRecordId: "rights-001",
    residentId: "resident-001",
    rightsNoticeVersion: "1.0",
    acknowledged: false,
    createdAt: "2026-12-24T12:00:00.000Z",
    version: 1,
    ...overrides,
  } as ResidentRightsRecord;
}

function createRepository(
  initial: ResidentRightsRecord[] = [],
): ResidentRightsRepository {
  const records = new Map(
    initial.map((record) => [
      record.rightsRecordId,
      record,
    ]),
  );

  return {
    async create(record) {
      if (records.has(record.rightsRecordId)) {
        throw new Error("Duplicate rights record");
      }

      records.set(record.rightsRecordId, record);
      return record;
    },

    async findById(rightsRecordId) {
      return records.get(rightsRecordId) ?? null;
    },

    async findByResident(residentId) {
      return [...records.values()].filter(
        (record) => record.residentId === residentId,
      );
    },

    async update(input) {
      const current = records.get(input.rightsRecordId);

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

      records.set(input.rightsRecordId, updated);
      return updated;
    },
  } as ResidentRightsRepository;
}

function createAuditWriter(): ResidentRightsAuditWriter {
  return {
    write: vi.fn(async () => undefined),
  };
}

function createService(
  repository: ResidentRightsRepository,
  auditWriter: ResidentRightsAuditWriter,
) {
  return new ResidentRightsService({
    repository,
    auditWriter,
    idGenerator: () => "generated-rights-id",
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

describe("ResidentRightsService", () => {
  it("creates a rights record for a resident", async () => {
    const repository = createRepository();
    const auditWriter = createAuditWriter();
    const service = createService(repository, auditWriter);

    const result = await service.createRightsRecord(
      {
        residentId: "resident-001",
        rightsNoticeVersion: "1.0",
      },
      caseWorkerActor,
    );

    expect(result.residentId).toBe("resident-001");
    expect(result.acknowledged).toBe(false);
    expect(result.version).toBe(1);
    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("allows a resident to retrieve their own rights record", async () => {
    const record = createRightsRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getRightsRecord(
      record.rightsRecordId,
      residentActor,
    );

    expect(result?.residentId).toBe("resident-001");
  });

  it("rejects a resident attempting to retrieve another resident's record", async () => {
    const record = createRightsRecord({
      residentId: "resident-002",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.getRightsRecord(
        record.rightsRecordId,
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ResidentRightsError);
  });

  it("records resident acknowledgment of a rights notice", async () => {
    const record = createRightsRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.acknowledgeRightsNotice(
      {
        rightsRecordId: record.rightsRecordId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(result.acknowledged).toBe(true);
    expect(result.version).toBe(2);
  });

  it("rejects acknowledgment when the supplied version is stale", async () => {
    const record = createRightsRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.acknowledgeRightsNotice(
        {
          rightsRecordId: record.rightsRecordId,
          expectedVersion: 99,
        },
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ResidentRightsError);
  });

  it("does not interpret acknowledgment as a waiver of rights", async () => {
    const record = createRightsRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.acknowledgeRightsNotice(
      {
        rightsRecordId: record.rightsRecordId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(result.acknowledged).toBe(true);
    expect(result).not.toHaveProperty("rightsWaived");
    expect(result).not.toHaveProperty("waiverAccepted");
  });

  it("allows an assigned case worker to access the resident's record", async () => {
    const record = createRightsRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getRightsRecord(
      record.rightsRecordId,
      caseWorkerActor,
    );

    expect(result?.rightsRecordId).toBe(record.rightsRecordId);
  });

  it("records acknowledgment in the audit writer", async () => {
    const record = createRightsRecord();
    const auditWriter = createAuditWriter();

    const service = createService(
      createRepository([record]),
      auditWriter,
    );

    await service.acknowledgeRightsNotice(
      {
        rightsRecordId: record.rightsRecordId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("does not mutate the original rights record", async () => {
    const record = createRightsRecord();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await service.acknowledgeRightsNotice(
      {
        rightsRecordId: record.rightsRecordId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(record).toEqual(original);
  });

  it("returns an empty result for a resident without a rights record", async () => {
    const repository = createRepository();

    const records = await repository.findByResident(
      "resident-001",
    );

    expect(records).toEqual([]);
  });
});
