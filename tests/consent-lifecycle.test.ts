import { describe, expect, it, vi } from "vitest";

import {
  ConsentLifecycleService,
  ConsentLifecycleError,
} from "../src/services/consent-lifecycle.js";

import type {
  ConsentRecord,
  ConsentRepository,
  ConsentRecordAdapter,
  ConsentTransaction,
  ConsentAuditEvent,
} from "../src/services/consent-lifecycle.js";

const RESIDENT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_RESIDENT_ID = "22222222-2222-4222-8222-222222222222";
const CONSENT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_CONSENT_ID = "44444444-4444-4444-8444-444444444444";
const ACTOR_ID = "55555555-5555-4555-8555-555555555555";

const NOW = "2026-12-24T12:00:00.000Z";
const FUTURE = "2027-12-24T12:00:00.000Z";
const PAST = "2026-12-23T12:00:00.000Z";

function createConsentRecord(
  overrides: Partial<ConsentRecord> = {},
): ConsentRecord {
  return {
    consentId: CONSENT_ID,
    residentId: RESIDENT_ID,
    contractVersion: "1.0.0",
    purpose: "APPLICATION_COORDINATION",
    scope: {
      programs: ["SNAP"],
      permissions: [
        "READ_APPLICATION_STATUS",
        "READ_DEADLINES",
      ],
      recipient: "FSSA_AUTO_APPLY",
    },
    status: "ACTIVE",
    issuedAt: NOW,
    expiresAt: FUTURE,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createAdapter(): ConsentRecordAdapter {
  return {
    inspect(record) {
      return {
        id: record.consentId,
        residentId: record.residentId,
        status: record.status,
        expiresAt: record.expiresAt,
        revokedAt: record.revokedAt ?? null,
      };
    },

    revoke(record, revokedAt) {
      return {
        ...record,
        status: "REVOKED",
        revokedAt,
        updatedAt: revokedAt,
      };
    },

    expire(record, expiredAt = NOW) {
      return {
        ...record,
        status: "EXPIRED",
        revokedAt: undefined,
        updatedAt: expiredAt,
      };
    },
  };
}

function createRepository(
  initial: ConsentRecord[] = [],
) {
  const records = new Map(
    initial.map((record) => [
      record.consentId,
      record,
    ]),
  );

  const auditEvents: ConsentAuditEvent[] = [];

  const transaction = vi.fn(
    async <T>(
      operation: (
        tx: ConsentTransaction,
      ) => Promise<T>,
    ): Promise<T> => {
      const tx: ConsentTransaction = {
        async findByIdForUpdate(consentId) {
          return records.get(consentId) ?? null;
        },

        async findByResident(residentId) {
          return [...records.values()].filter(
            (record) =>
              record.residentId === residentId,
          );
        },

        async insertIfNoActiveConflict(
          record,
          now,
        ) {
          const duplicate = [...records.values()].some(
            (existing) =>
              existing.residentId === record.residentId &&
              existing.purpose === record.purpose &&
              existing.scope.recipient ===
                record.scope.recipient &&
              existing.status === "ACTIVE" &&
              Date.parse(existing.expiresAt) >
                Date.parse(now),
          );

          if (duplicate) {
            return false;
          }

          records.set(record.consentId, record);
          return true;
        },

        async replace(record) {
          records.set(record.consentId, record);
        },

        async appendAudit(event) {
          auditEvents.push(event);
        },
      };

      return operation(tx);
    },
  );

  const repository: ConsentRepository = {
    transaction,
  };

  return {
    repository,
    records,
    auditEvents,
    transaction,
  };
}

function createService(
  repository: ConsentRepository,
) {
  return new ConsentLifecycleService(
    repository,
    createAdapter(),
    () => new Date(NOW),
  );
}

describe("ConsentLifecycleService", () => {
  it("creates a valid active consent record", async () => {
    const store = createRepository();
    const service = createService(store.repository);
    const record = createConsentRecord({
      consentId: OTHER_CONSENT_ID,
    });

    const result = await service.createConsent(
      record,
      ACTOR_ID,
    );

    expect(result).toEqual(record);
    expect(store.records.get(OTHER_CONSENT_ID)).toEqual(
      record,
    );

    expect(store.auditEvents).toHaveLength(1);
    expect(store.auditEvents[0]).toMatchObject({
      consentId: OTHER_CONSENT_ID,
      residentId: RESIDENT_ID,
      action: "CONSENT_CREATED",
      actorId: ACTOR_ID,
    });
  });

  it("rejects a record that fails contract validation", async () => {
    const store = createRepository();
    const service = createService(store.repository);

    await expect(
      service.createConsent(
        {
          consentId: "invalid-id",
          residentId: RESIDENT_ID,
        },
        ACTOR_ID,
      ),
    ).rejects.toMatchObject({
      code: "INVALID_CONSENT",
    });

    expect(store.records.size).toBe(0);
    expect(store.auditEvents).toHaveLength(0);
  });

  it("rejects consent that is already expired", async () => {
    const store = createRepository();
    const service = createService(store.repository);

    const expiredRecord = createConsentRecord({
      expiresAt: PAST,
    });

    await expect(
      service.createConsent(
        expiredRecord,
        ACTOR_ID,
      ),
    ).rejects.toMatchObject({
      code: "INVALID_CONSENT",
    });

    expect(store.records.size).toBe(0);
  });

  it("rejects duplicate active consent", async () => {
    const existing = createConsentRecord();
    const store = createRepository([existing]);
    const service = createService(store.repository);

    const duplicate = createConsentRecord({
      consentId: OTHER_CONSENT_ID,
    });

    await expect(
      service.createConsent(
        duplicate,
        ACTOR_ID,
      ),
    ).rejects.toMatchObject({
      code: "DUPLICATE_ACTIVE_CONSENT",
    });

    expect(store.records.size).toBe(1);
    expect(store.auditEvents).toHaveLength(0);
  });

  it("retrieves consent belonging to the requested resident", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    const result = await service.getConsent(
      record.consentId,
      RESIDENT_ID,
    );

    expect(result).toEqual(record);
  });

  it("returns null when consent does not exist", async () => {
    const store = createRepository();
    const service = createService(store.repository);

    const result = await service.getConsent(
      CONSENT_ID,
      RESIDENT_ID,
    );

    expect(result).toBeNull();
  });

  it("rejects retrieval by a different resident", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    await expect(
      service.getConsent(
        record.consentId,
        OTHER_RESIDENT_ID,
      ),
    ).rejects.toMatchObject({
      code: "RESIDENT_MISMATCH",
    });
  });

  it("returns only the requested resident's consent history", async () => {
    const first = createConsentRecord();

    const second = createConsentRecord({
      consentId: OTHER_CONSENT_ID,
      purpose: "DOCUMENT_COORDINATION",
    });

    const otherResident = createConsentRecord({
      consentId: "66666666-6666-4666-8666-666666666666",
      residentId: OTHER_RESIDENT_ID,
    });

    const store = createRepository([
      first,
      second,
      otherResident,
    ]);

    const service = createService(store.repository);

    const result = await service.getResidentConsents(
      RESIDENT_ID,
    );

    expect(result).toHaveLength(2);
    expect(
      result.every(
        (record) => record.residentId === RESIDENT_ID,
      ),
    ).toBe(true);
  });

  it("revokes active consent and records an audit event", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    const result = await service.revokeConsent({
      consentId: record.consentId,
      residentId: RESIDENT_ID,
      actorId: ACTOR_ID,
      reason: "Resident requested revocation.",
    });

    expect(result.status).toBe("REVOKED");
    expect(result.revokedAt).toBe(NOW);
    expect(result.updatedAt).toBe(NOW);

    expect(store.auditEvents).toHaveLength(1);
    expect(store.auditEvents[0]).toMatchObject({
      consentId: record.consentId,
      residentId: RESIDENT_ID,
      action: "CONSENT_REVOKED",
      actorId: ACTOR_ID,
      reason: "Resident requested revocation.",
    });
  });

  it("rejects revocation for a different resident", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    await expect(
      service.revokeConsent({
        consentId: record.consentId,
        residentId: OTHER_RESIDENT_ID,
        actorId: ACTOR_ID,
        reason: "Revocation requested.",
      }),
    ).rejects.toMatchObject({
      code: "RESIDENT_MISMATCH",
    });

    expect(store.auditEvents).toHaveLength(0);
    expect(store.records.get(record.consentId)?.status)
      .toBe("ACTIVE");
  });

  it("rejects revocation without an actor or reason", async () => {
    const store = createRepository([
      createConsentRecord(),
    ]);

    const service = createService(store.repository);

    await expect(
      service.revokeConsent({
        consentId: CONSENT_ID,
        residentId: RESIDENT_ID,
        actorId: " ",
        reason: "Revocation requested.",
      }),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });

    await expect(
      service.revokeConsent({
        consentId: CONSENT_ID,
        residentId: RESIDENT_ID,
        actorId: ACTOR_ID,
        reason: " ",
      }),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });

  it("does not modify an already revoked consent", async () => {
    const record = createConsentRecord({
      status: "REVOKED",
      revokedAt: NOW,
      updatedAt: NOW,
    });

    const store = createRepository([record]);
    const service = createService(store.repository);

    const result = await service.revokeConsent({
      consentId: record.consentId,
      residentId: RESIDENT_ID,
      actorId: ACTOR_ID,
      reason: "Repeated request.",
    });

    expect(result).toEqual(record);
    expect(store.auditEvents).toHaveLength(0);
  });

  it("rejects revocation when the consent does not exist", async () => {
    const store = createRepository();
    const service = createService(store.repository);

    await expect(
      service.revokeConsent({
        consentId: CONSENT_ID,
        residentId: RESIDENT_ID,
        actorId: ACTOR_ID,
        reason: "Resident request.",
      }),
    ).rejects.toMatchObject({
      code: "CONSENT_NOT_FOUND",
    });
  });

  it("expires an active consent whose expiration has passed", async () => {
    const record = createConsentRecord({
      issuedAt: "2026-12-01T12:00:00.000Z",
      expiresAt: PAST,
    });

    const store = createRepository([record]);
    const service = createService(store.repository);

    const result = await service.expireConsent({
      consentId: record.consentId,
      actorId: ACTOR_ID,
    });

    expect(result?.status).toBe("EXPIRED");

    expect(store.auditEvents).toHaveLength(1);
    expect(store.auditEvents[0]).toMatchObject({
      action: "CONSENT_EXPIRED",
      actorId: ACTOR_ID,
    });
  });

  it("does not expire consent before its expiration time", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    const result = await service.expireConsent({
      consentId: record.consentId,
      actorId: ACTOR_ID,
    });

    expect(result).toEqual(record);
    expect(store.auditEvents).toHaveLength(0);
  });

  it("returns null when expiration targets a missing record", async () => {
    const store = createRepository();
    const service = createService(store.repository);

    const result = await service.expireConsent({
      consentId: CONSENT_ID,
      actorId: ACTOR_ID,
    });

    expect(result).toBeNull();
  });

  it("denies authorization when consent does not exist", async () => {
    const store = createRepository();
    const service = createService(store.repository);
    const evaluator = vi.fn(() => "ALLOWED");

    const result = await service.authorizeConsent(
      CONSENT_ID,
      {},
      evaluator,
    );

    expect(result).toEqual({
      outcome: "DENY",
      reason: "CONSENT_NOT_FOUND",
    });

    expect(evaluator).not.toHaveBeenCalled();
  });

  it("denies authorization for revoked consent", async () => {
    const record = createConsentRecord({
      status: "REVOKED",
      revokedAt: NOW,
      updatedAt: NOW,
    });

    const store = createRepository([record]);
    const service = createService(store.repository);
    const evaluator = vi.fn(() => "ALLOWED");

    const result = await service.authorizeConsent(
      record.consentId,
      {},
      evaluator,
    );

    expect(result).toEqual({
      outcome: "DENY",
      reason: "CONSENT_INACTIVE",
    });

    expect(evaluator).not.toHaveBeenCalled();
  });

  it("denies authorization when consent has expired", async () => {
    const record = createConsentRecord({
      issuedAt: "2026-12-01T12:00:00.000Z",
      expiresAt: PAST,
    });

    const store = createRepository([record]);
    const service = createService(store.repository);
    const evaluator = vi.fn(() => "ALLOWED");

    const result = await service.authorizeConsent(
      record.consentId,
      {},
      evaluator,
    );

    expect(result).toEqual({
      outcome: "DENY",
      reason: "CONSENT_EXPIRED",
    });

    expect(evaluator).not.toHaveBeenCalled();
  });

  it("delegates authorization for active and unexpired consent", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);
    const evaluator = vi.fn(() => ({
      decision: "ALLOW",
    }));

    const request = {
      purpose: "APPLICATION_COORDINATION",
    };

    const result = await service.authorizeConsent(
      record.consentId,
      request,
      evaluator,
    );

    expect(result).toEqual({
      outcome: "EVALUATED",
      result: {
        decision: "ALLOW",
      },
    });

    expect(evaluator).toHaveBeenCalledWith(
      record,
      request,
    );
  });

  it("uses repository transactions for lifecycle operations", async () => {
    const record = createConsentRecord();
    const store = createRepository([record]);
    const service = createService(store.repository);

    await service.getConsent(
      record.consentId,
      RESIDENT_ID,
    );

    await service.getResidentConsents(RESIDENT_ID);

    expect(store.transaction).toHaveBeenCalledTimes(2);
  });
});
