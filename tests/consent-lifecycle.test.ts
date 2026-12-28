
import { describe, expect, it, vi } from "vitest";

import {
  ConsentLifecycleService,
  ConsentLifecycleError,
} from "../src/services/consent-lifecycle.js";

import type {
  ConsentRepository,
  ConsentAuditWriter,
} from "../src/services/consent-lifecycle.js";

import type {
  ConsentRecord,
} from "../src/contracts/consent.js";

function createConsentRecord(
  overrides: Partial<ConsentRecord> = {},
): ConsentRecord {
  return {
    consentId: "consent-001",
    residentId: "resident-001",
    purpose: "benefits_application",
    status: "active",
    grantedAt: "2026-12-24T12:00:00.000Z",
    expiresAt: undefined,
    version: 1,
    ...overrides,
  } as ConsentRecord;
}

function createRepository(
  initial: ConsentRecord[] = [],
): ConsentRepository {
  const records = new Map(
    initial.map((record) => [record.consentId, record]),
  );

  return {
    async create(record) {
      if (records.has(record.consentId)) {
        throw new Error("Duplicate consent identifier");
      }

      records.set(record.consentId, record);
      return record;
    },

    async findById(consentId) {
      return records.get(consentId) ?? null;
    },

    async findActiveForResident(residentId, purpose) {
      return [...records.values()].filter(
        (record) =>
          record.residentId === residentId &&
          record.purpose === purpose &&
          record.status === "active",
      );
    },

    async update(input) {
      const current = records.get(input.consentId);

      if (!current || current.version !== input.expectedVersion) {
        return null;
      }

      const updated = {
        ...current,
        ...input.changes,
        version: current.version + 1,
      };

      records.set(input.consentId, updated);
      return updated;
    },
  } as ConsentRepository;
}

function createAuditWriter(): ConsentAuditWriter {
  return {
    write: vi.fn(async () => undefined),
  };
}

function createService(
  repository: ConsentRepository,
  auditWriter: ConsentAuditWriter,
) {
  return new ConsentLifecycleService({
    repository,
    auditWriter,
    idGenerator: () => "generated-consent-id",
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

describe("ConsentLifecycleService", () => {
  it("creates a consent record for the resident", async () => {
    const repository = createRepository();
    const auditWriter = createAuditWriter();
    const service = createService(repository, auditWriter);

    const result = await service.grantConsent(
      {
        residentId: "resident-001",
        purpose: "benefits_application",
      },
      residentActor,
    );

    expect(result.residentId).toBe("resident-001");
    expect(result.status).toBe("active");
    expect(result.version).toBe(1);
    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("rejects a resident granting consent for another resident", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    await expect(
      service.grantConsent(
        {
          residentId: "resident-002",
          purpose: "benefits_application",
        },
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ConsentLifecycleError);
  });

  it("allows an authorized case worker to access the assigned resident", async () => {
    const record = createConsentRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getConsent(
      record.consentId,
      caseWorkerActor,
    );

    expect(result?.consentId).toBe(record.consentId);
  });

  it("rejects a case worker attempting to access another resident", async () => {
    const record = createConsentRecord({
      residentId: "resident-002",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.getConsent(
        record.consentId,
        caseWorkerActor,
      ),
    ).rejects.toBeInstanceOf(ConsentLifecycleError);
  });

  it("revokes consent and increments the record version", async () => {
    const record = createConsentRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.revokeConsent(
      {
        consentId: record.consentId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(result.status).toBe("revoked");
    expect(result.version).toBe(2);
  });

  it("rejects a stale version during consent revocation", async () => {
    const record = createConsentRecord();
    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.revokeConsent(
        {
          consentId: record.consentId,
          expectedVersion: 99,
        },
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ConsentLifecycleError);
  });

  it("does not silently grant access when a consent record is missing", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    const result = await service.getConsent(
      "missing-consent",
      residentActor,
    );

    expect(result).toBeNull();
  });

  it("does not treat revoked consent as active", async () => {
    const record = createConsentRecord({
      status: "revoked",
    });

    const repository = createRepository([record]);

    const active = await repository.findActiveForResident(
      "resident-001",
      "benefits_application",
    );

    expect(active).toHaveLength(0);
  });

  it("records consent revocation in the audit writer", async () => {
    const record = createConsentRecord();
    const auditWriter = createAuditWriter();

    const service = createService(
      createRepository([record]),
      auditWriter,
    );

    await service.revokeConsent(
      {
        consentId: record.consentId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("does not mutate the original consent record", async () => {
    const record = createConsentRecord();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await service.revokeConsent(
      {
        consentId: record.consentId,
        expectedVersion: 1,
      },
      residentActor,
    );

    expect(record).toEqual(original);
  });
});
