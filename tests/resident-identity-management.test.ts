import { describe, expect, it, vi } from "vitest";
import {
  ResidentIdentityManagementService,
  type IdentityManagementTransaction,
  type ResidentIdentityAuditEvent,
  type ResidentIdentityManagementRepository,
} from "../src/services/resident-identity-management.js";
import type { ResidentIdentityRecord } from "../src/services/resident-identity.js";

const timestamp = "2026-12-28T21:00:00.000Z";

const activeIdentity: ResidentIdentityRecord = {
  identityId: "identity-001",
  residentId: "resident-001",
  issuer: "https://identity.example.gov",
  subject: "external-subject-001",
  status: "ACTIVE",
};

const createInput = {
  residentId: "resident-001",
  issuer: "https://identity.example.gov",
  subject: "external-subject-001",
  actorId: "admin-001",
  reason: "Verified enrollment",
};

function createHarness(
  initialIdentity: ResidentIdentityRecord | null = null,
) {
  let identity = initialIdentity
    ? { ...initialIdentity }
    : null;

  const auditEvents: ResidentIdentityAuditEvent[] = [];

  const transaction: IdentityManagementTransaction = {
    findByIssuerSubjectForUpdate: vi.fn(
      async (issuer: string, subject: string) => {
        if (
          identity?.issuer === issuer &&
          identity.subject === subject
        ) {
          return { ...identity };
        }
        return null;
      },
    ),

    findByIdentityIdForUpdate: vi.fn(
      async (identityId: string) => {
        if (identity?.identityId === identityId) {
          return { ...identity };
        }
        return null;
      },
    ),

    createIdentity: vi.fn(async (input) => {
      if (identity) {
        return null;
      }

      identity = {
        ...activeIdentity,
        ...input,
      };

      return { ...identity };
    }),

    updateStatus: vi.fn(
      async (
        identityId,
        status,
      ) => {
        if (identity?.identityId === identityId) {
          identity = {
            ...identity,
            status,
          };
        }
      },
    ),

    appendAudit: vi.fn(async (event) => {
      auditEvents.push(event);
    }),
  };

  const repository: ResidentIdentityManagementRepository = {
    transaction: vi.fn(async (operation) =>
      operation(transaction),
    ),
  };

  const service = new ResidentIdentityManagementService(
    repository,
    () => new Date(timestamp),
  );

  return {
    service,
    repository,
    transaction,
    auditEvents,
    getIdentity: () => identity,
  };
}

describe("ResidentIdentityManagementService", () => {
  it("creates an active identity and records its creation audit event", async () => {
    const harness = createHarness();

    const result = await harness.service.create(createInput);

    expect(result).toEqual({
      success: true,
      identity: activeIdentity,
    });

    expect(harness.transaction.createIdentity).toHaveBeenCalledWith({
      residentId: createInput.residentId,
      issuer: createInput.issuer,
      subject: createInput.subject,
    });

    expect(harness.auditEvents).toEqual([
      {
        identityId: "identity-001",
        residentId: "resident-001",
        action: "IDENTITY_CREATED",
        occurredAt: timestamp,
        actorId: "admin-001",
        reason: "Verified enrollment",
      },
    ]);
  });

  it("rejects an empty resident ID", async () => {
    const harness = createHarness();

    await expect(
      harness.service.create({
        ...createInput,
        residentId: " ",
      }),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_RESIDENT_ID",
    });

    expect(harness.repository.transaction).not.toHaveBeenCalled();
  });

  it("rejects an empty issuer", async () => {
    const harness = createHarness();

    await expect(
      harness.service.create({
        ...createInput,
        issuer: " ",
      }),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_ISSUER",
    });
  });

  it("rejects an empty subject", async () => {
    const harness = createHarness();

    await expect(
      harness.service.create({
        ...createInput,
        subject: " ",
      }),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_SUBJECT",
    });
  });

  it("rejects an empty actor ID", async () => {
    const harness = createHarness();

    await expect(
      harness.service.create({
        ...createInput,
        actorId: " ",
      }),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_ACTOR_ID",
    });
  });

  it("rejects an empty audit reason", async () => {
    const harness = createHarness();

    await expect(
      harness.service.create({
        ...createInput,
        reason: " ",
      }),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_REASON",
    });
  });

  it("rejects an identity that already exists", async () => {
    const harness = createHarness(activeIdentity);

    await expect(
      harness.service.create(createInput),
    ).resolves.toEqual({
      success: false,
      reason: "IDENTITY_ALREADY_EXISTS",
    });

    expect(harness.transaction.createIdentity).not.toHaveBeenCalled();
    expect(harness.transaction.appendAudit).not.toHaveBeenCalled();
  });

  it("rejects creation when the repository reports a duplicate", async () => {
    const harness = createHarness();

    vi.mocked(harness.transaction.createIdentity)
      .mockResolvedValueOnce(null);

    await expect(
      harness.service.create(createInput),
    ).resolves.toEqual({
      success: false,
      reason: "IDENTITY_ALREADY_EXISTS",
    });

    expect(harness.transaction.appendAudit).not.toHaveBeenCalled();
  });

  it("disables an active identity and records the audit event", async () => {
    const harness = createHarness(activeIdentity);

    const result = await harness.service.disable(
      "identity-001",
      "admin-002",
      "Resident requested suspension",
    );

    expect(result).toEqual({
      success: true,
      identity: {
        ...activeIdentity,
        status: "DISABLED",
      },
    });

    expect(harness.transaction.updateStatus).toHaveBeenCalledWith(
      "identity-001",
      "DISABLED",
      timestamp,
    );

    expect(harness.auditEvents).toEqual([
      {
        identityId: "identity-001",
        residentId: "resident-001",
        action: "IDENTITY_DISABLED",
        occurredAt: timestamp,
        actorId: "admin-002",
        reason: "Resident requested suspension",
      },
    ]);
  });

  it("rejects disabling an identity that is already disabled", async () => {
    const harness = createHarness({
      ...activeIdentity,
      status: "DISABLED",
    });

    await expect(
      harness.service.disable("identity-001", "admin-001"),
    ).resolves.toEqual({
      success: false,
      reason: "IDENTITY_ALREADY_DISABLED",
    });

    expect(harness.transaction.updateStatus).not.toHaveBeenCalled();
    expect(harness.transaction.appendAudit).not.toHaveBeenCalled();
  });

  it("revokes an active identity and records the audit event", async () => {
    const harness = createHarness(activeIdentity);

    const result = await harness.service.revoke(
      "identity-001",
      "admin-003",
      "Identity compromised",
    );

    expect(result).toEqual({
      success: true,
      identity: {
        ...activeIdentity,
        status: "REVOKED",
      },
    });

    expect(harness.transaction.updateStatus).toHaveBeenCalledWith(
      "identity-001",
      "REVOKED",
      timestamp,
    );

    expect(harness.auditEvents).toEqual([
      {
        identityId: "identity-001",
        residentId: "resident-001",
        action: "IDENTITY_REVOKED",
        occurredAt: timestamp,
        actorId: "admin-003",
        reason: "Identity compromised",
      },
    ]);
  });

  it("allows revocation of a disabled identity", async () => {
    const harness = createHarness({
      ...activeIdentity,
      status: "DISABLED",
    });

    await expect(
      harness.service.revoke("identity-001", "admin-001"),
    ).resolves.toEqual({
      success: true,
      identity: {
        ...activeIdentity,
        status: "REVOKED",
      },
    });

    expect(harness.auditEvents[0]?.action).toBe("IDENTITY_REVOKED");
  });

  it("rejects changes to an already revoked identity", async () => {
    const harness = createHarness({
      ...activeIdentity,
      status: "REVOKED",
    });

    await expect(
      harness.service.disable("identity-001", "admin-001"),
    ).resolves.toEqual({
      success: false,
      reason: "IDENTITY_ALREADY_REVOKED",
    });

    expect(harness.transaction.updateStatus).not.toHaveBeenCalled();
    expect(harness.transaction.appendAudit).not.toHaveBeenCalled();
  });

  it("rejects an empty identity ID", async () => {
    const harness = createHarness();

    await expect(
      harness.service.disable(" ", "admin-001"),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_IDENTITY_ID",
    });

    expect(harness.repository.transaction).not.toHaveBeenCalled();
  });

  it("rejects an empty actor ID when disabling", async () => {
    const harness = createHarness();

    await expect(
      harness.service.disable("identity-001", " "),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_ACTOR_ID",
    });
  });

  it("rejects an empty reason when revoking", async () => {
    const harness = createHarness();

    await expect(
      harness.service.revoke("identity-001", "admin-001", " "),
    ).resolves.toEqual({
      success: false,
      reason: "INVALID_REASON",
    });
  });

  it("returns not found when disabling an unknown identity", async () => {
    const harness = createHarness();

    await expect(
      harness.service.disable("identity-missing", "admin-001"),
    ).resolves.toEqual({
      success: false,
      reason: "IDENTITY_NOT_FOUND",
    });
  });

  it("does not write an audit event when a status change is rejected", async () => {
    const harness = createHarness({
      ...activeIdentity,
      status: "DISABLED",
    });

    await harness.service.disable("identity-001", "admin-001");

    expect(harness.auditEvents).toHaveLength(0);
    expect(harness.transaction.appendAudit).not.toHaveBeenCalled();
  });
});
