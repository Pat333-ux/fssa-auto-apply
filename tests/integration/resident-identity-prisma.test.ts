import "dotenv/config";

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

import { ResidentIdentityManagementService } from "../../src/services/resident-identity-management.js";
import { PrismaResidentIdentityManagementRepository } from "../../src/services/prisma-resident-identity-management-repository.js";

const databaseUrl = process.env.DATABASE_URL;
const integrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true";

function isSafeLocalDatabase(): boolean {
  if (!databaseUrl) {
    return false;
  }

  try {
    const url = new URL(databaseUrl);

    return (
      ["localhost", "127.0.0.1", "::1"].includes(url.hostname) &&
      url.pathname === "/fssa_auto_apply"
    );
  } catch {
    return false;
  }
}

const safeDatabase = isSafeLocalDatabase();

if (integrationEnabled && !safeDatabase) {
  throw new Error(
    "Database integration tests require the local fssa_auto_apply database."
  );
}

const describeDatabase = integrationEnabled && safeDatabase
  ? describe
  : describe.skip;

describeDatabase("Resident identity Prisma integration", () => {
  let prisma: PrismaClient;
  let repository: PrismaResidentIdentityManagementRepository;
  let service: ResidentIdentityManagementService;

  const createdIdentityIds: string[] = [];

  function createInput() {
    const unique = randomUUID();

    return {
      residentId: `integration-resident-${unique}`,
      issuer: `https://integration-test-${unique}.example`,
      subject: `subject-${unique}`,
      actorId: "integration-test-actor",
      reason: "Automated database integration test",
    };
  }

  beforeAll(async () => {
    prisma = new PrismaClient();
    await prisma.$connect();

    repository = new PrismaResidentIdentityManagementRepository(prisma);
    service = new ResidentIdentityManagementService(repository);
  });

  afterAll(async () => {
    if (createdIdentityIds.length > 0) {
      await prisma.residentIdentityAuditEvent.deleteMany({
        where: {
          identityId: {
            in: createdIdentityIds,
          },
        },
      });

      await prisma.residentIdentity.deleteMany({
        where: {
          identityId: {
            in: createdIdentityIds,
          },
        },
      });
    }

    await prisma.$disconnect();
  });

  it("creates an identity and persists its audit event", async () => {
    const input = createInput();

    const result = await service.create(input);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(`Identity creation failed: ${result.reason}`);
    }

    const identity = result.identity;
    createdIdentityIds.push(identity.identityId);

    const persisted = await prisma.residentIdentity.findUnique({
      where: {
        identityId: identity.identityId,
      },
    });

    expect(persisted).not.toBeNull();
    expect(persisted?.residentId).toBe(input.residentId);
    expect(persisted?.issuer).toBe(input.issuer);
    expect(persisted?.subject).toBe(input.subject);
    expect(persisted?.status).toBe("ACTIVE");

    const auditEvents =
      await prisma.residentIdentityAuditEvent.findMany({
        where: {
          identityId: identity.identityId,
        },
      });

    expect(auditEvents).toHaveLength(1);
    expect(auditEvents[0]?.action).toBe("IDENTITY_CREATED");
    expect(auditEvents[0]?.actorId).toBe(input.actorId);
  });

  it("prevents concurrent duplicate identity creation", async () => {
    const input = createInput();

    const results = await Promise.all([
      service.create(input),
      service.create(input),
    ]);

    const successful = results.filter((result) => result.success);
    const rejected = results.filter((result) => !result.success);

    expect(successful).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const created = successful[0];

    if (!created || !created.success) {
      throw new Error("Expected exactly one successful identity creation.");
    }

    createdIdentityIds.push(created.identity.identityId);

    expect(rejected[0]).toMatchObject({
      success: false,
      reason: "IDENTITY_ALREADY_EXISTS",
    });

    const count = await prisma.residentIdentity.count({
      where: {
        issuer: input.issuer,
        subject: input.subject,
      },
    });

    expect(count).toBe(1);
  });

  it("persists disable and revoke status changes with audit events", async () => {
    const input = createInput();

    const created = await service.create(input);

    expect(created.success).toBe(true);

    if (!created.success) {
      throw new Error(`Identity creation failed: ${created.reason}`);
    }

    const identityId = created.identity.identityId;
    createdIdentityIds.push(identityId);

    const disabled = await service.disable(
      identityId,
      input.actorId,
      "Integration test disable",
    );

    expect(disabled.success).toBe(true);

    const revoked = await service.revoke(
      identityId,
      input.actorId,
      "Integration test revoke",
    );

    expect(revoked.success).toBe(true);

    const persisted = await prisma.residentIdentity.findUnique({
      where: {
        identityId,
      },
    });

    expect(persisted?.status).toBe("REVOKED");
    expect(persisted?.disabledAt).not.toBeNull();
    expect(persisted?.revokedAt).not.toBeNull();

    const auditEvents =
      await prisma.residentIdentityAuditEvent.findMany({
        where: {
          identityId,
        },
        orderBy: {
          occurredAt: "asc",
        },
      });

    expect(auditEvents.map((event) => event.action)).toEqual([
      "IDENTITY_CREATED",
      "IDENTITY_DISABLED",
      "IDENTITY_REVOKED",
    ]);
  });

  it("rolls back identity creation when its audit write fails", async () => {
    const input = createInput();

    await expect(
      repository.transaction(async (transaction) => {
        const identity = await transaction.createIdentity({
          residentId: input.residentId,
          issuer: input.issuer,
          subject: input.subject,
        });

        await transaction.appendAudit({
          identityId: identity.identityId,
          residentId: identity.residentId,
          action: "INVALID_AUDIT_ACTION" as never,
          occurredAt: new Date().toISOString(),
          actorId: input.actorId,
          reason: "Intentional rollback test",
        });
      }),
    ).rejects.toThrow();

    const persisted = await prisma.residentIdentity.findUnique({
      where: {
        issuer_subject: {
          issuer: input.issuer,
          subject: input.subject,
        },
      },
    });

    expect(persisted).toBeNull();
  });
});
