import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

import {
  ActionEngineService,
  type ActionTransitionRequest
} from "../../../src/intelligence/action-engine/service";

import type { ActionOrchestrator } from "../../../src/intelligence/action-engine/action-orchestrator";
import type { ActionAuditService } from "../../../src/intelligence/action-engine/persistence/action-audit.service";

const HMAC_SECRET =
  "test-only-action-engine-hmac-secret-at-least-32-bytes";

const currentAction = {
  actionId: "action-test-001",
  schemaVersion: "1.0.0",
  residentReference: "resident-test-001",
  category: "DOCUMENTATION",
  priority: "HIGH",
  status: "IN_PROGRESS",
  title: "Submit requested documentation",
  description: "Documentation is required.",
  recommendedAction: "Submit the requested documents.",
  source: {},
  requiresHumanReview: false,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z")
};

const residentPrincipal = {
  sub: "resident-user-001",
  role: "RESIDENT" as const,
  residentIds: ["resident-test-001"]
};

function createRequest(
  overrides: Partial<ActionTransitionRequest> = {}
): ActionTransitionRequest {
  return {
    actionId: "action-test-001",
    residentId: "resident-test-001",
    nextStatus: "IN_PROGRESS",
    idempotencyKey: "test-key-0001",
    principal: residentPrincipal,
    ...overrides
  };
}

function createHarness(existingTransition: unknown = null) {
  const db = {
    actionLifecycleTransition: {
      findUnique: vi.fn().mockResolvedValue(existingTransition)
    },
    residentAction: {
      findFirst: vi.fn().mockResolvedValue(currentAction)
    },
    $transaction: vi.fn()
  } as unknown as PrismaClient;

  const orchestrator = {
    previewTransition: vi.fn()
  } as unknown as ActionOrchestrator;

  const auditService = {
    recordInTransaction: vi.fn(),
    verifyIntegrity: vi.fn()
  } as unknown as ActionAuditService;

  const service = new ActionEngineService(
    db,
    orchestrator,
    {
      hmacSecret: HMAC_SECRET,
      rulesetVersion: "test-ruleset-1"
    },
    auditService
  );

  return {
    service,
    db,
    orchestrator,
    auditService
  };
}

describe("ActionEngineService.recordTransition", () => {
  it("rejects a request without an authenticated principal", async () => {
    const { service, db } = createHarness();

    await expect(
      service.recordTransition(
        createRequest({ principal: undefined })
      )
    ).rejects.toThrow(
      "An authenticated principal is required."
    );

    expect(db.actionLifecycleTransition.findUnique).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a case coordinator", async () => {
    const { service, db } = createHarness();

    await expect(
      service.recordTransition(
        createRequest({
          principal: {
            sub: "coordinator-001",
            role: "CASE_COORDINATOR",
            residentIds: ["resident-test-001"]
          }
        })
      )
    ).rejects.toThrow(
      "This principal is not authorized for this transition."
    );

    expect(db.actionLifecycleTransition.findUnique).not.toHaveBeenCalled();
  });

  it("rejects a resident attempting to act for another resident", async () => {
    const { service, db } = createHarness();

    await expect(
      service.recordTransition(
        createRequest({
          residentId: "resident-other-001"
        })
      )
    ).rejects.toThrow(
      "Resident ownership verification failed."
    );

    expect(db.actionLifecycleTransition.findUnique).not.toHaveBeenCalled();
  });

  it("does not allow a resident to complete an action", async () => {
    const { service, db } = createHarness();

    await expect(
      service.recordTransition(
        createRequest({
          nextStatus: "COMPLETED"
        })
      )
    ).rejects.toThrow(
      "Only an authorized operator may complete this action."
    );

    expect(db.actionLifecycleTransition.findUnique).not.toHaveBeenCalled();
  });

  it("requires a reason when dismissing an action", async () => {
    const { service, db } = createHarness();

    await expect(
      service.recordTransition(
        createRequest({
          nextStatus: "DISMISSED",
          reason: "   "
        })
      )
    ).rejects.toThrow(
      "A reason is required to dismiss an action."
    );

    expect(db.actionLifecycleTransition.findUnique).not.toHaveBeenCalled();
  });

  it("returns the existing action for a matching idempotent replay", async () => {
    const existingTransition = {
      transitionId: "existing-transition-digest",
      actionId: "action-test-001",
      toStatus: "IN_PROGRESS",
      actorType: "RESIDENT",
      actorId: "resident-user-001",
      reason: null
    };

    const {
      service,
      db,
      orchestrator,
      auditService
    } = createHarness(existingTransition);

    const result = await service.recordTransition(createRequest());

    expect(result).toMatchObject({
      success: true,
      action: currentAction,
      message: "Action transition already recorded.",
      replayed: true
    });

    expect(db.residentAction.findFirst).toHaveBeenCalledOnce();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(orchestrator.previewTransition).not.toHaveBeenCalled();
    expect(auditService.recordInTransaction).not.toHaveBeenCalled();
  });

  it("rejects reuse of an idempotency key for a different transition", async () => {
    const existingTransition = {
      transitionId: "existing-transition-digest",
      actionId: "action-test-001",
      toStatus: "IN_PROGRESS",
      actorType: "RESIDENT",
      actorId: "resident-user-001",
      reason: null
    };

    const { service, db } = createHarness(existingTransition);

    await expect(
      service.recordTransition(
        createRequest({
          nextStatus: "DISMISSED",
          reason: "No longer needed"
        })
      )
    ).rejects.toThrow(
      "Idempotency key has already been used for a different transition."
    );

    expect(db.residentAction.findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a replay when the recorded actor does not match", async () => {
    const existingTransition = {
      transitionId: "existing-transition-digest",
      actionId: "action-test-001",
      toStatus: "IN_PROGRESS",
      actorType: "RESIDENT",
      actorId: "different-resident-user",
      reason: null
    };

    const { service, db } = createHarness(existingTransition);

    await expect(
      service.recordTransition(createRequest())
    ).rejects.toThrow(
      "Idempotency key has already been used for a different transition."
    );

    expect(db.residentAction.findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("ActionEngineService.recordTransition transaction", () => {
  function createTransactionHarness() {
    const harness = createHarness();

    const updatedAction = {
      ...currentAction,
      status: "COMPLETED",
      completedAt: new Date("2026-01-03T00:00:00.000Z")
    };

    const transaction = {
      actionLifecycleTransition: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({})
      },
      residentAction: {
        findFirst: vi.fn().mockResolvedValue(currentAction),
        update: vi.fn().mockResolvedValue(updatedAction)
      }
    };

    const runner = vi.fn(
      async (
        callback: (tx: never) => Promise<unknown>,
        _options: unknown
      ) => callback(transaction as never)
    );

    (
      harness.db as unknown as {
        $transaction: typeof runner
      }
    ).$transaction = runner;

    vi.mocked(harness.orchestrator.previewTransition).mockReturnValue({
      success: true,
      auditEvent: {
        eventId: "temporary-event-id",
        actionId: currentAction.actionId,
        eventType: "ACTION_COMPLETED",
        actorType: "OPERATOR",
        occurredAt: new Date("2026-01-03T00:00:00.000Z")
      }
    } as never);

    return {
      ...harness,
      transaction,
      runner,
      updatedAction
    };
  }

  const adminPrincipal = {
    sub: "admin-user-001",
    role: "ADMIN" as const,
    residentIds: []
  };

  it("commits the action update, lifecycle record, and audit event in one serializable transaction", async () => {
    const {
      service,
      transaction,
      runner,
      orchestrator,
      auditService,
      updatedAction
    } = createTransactionHarness();

    const result = await service.recordTransition(
      createRequest({
        nextStatus: "COMPLETED",
        principal: adminPrincipal
      })
    );

    expect(result).toMatchObject({
      success: true,
      action: updatedAction,
      message: "Action status updated.",
      replayed: false
    });

    expect(runner).toHaveBeenCalledOnce();
    expect(runner.mock.calls[0]?.[1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });

    expect(transaction.residentAction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { actionId: "action-test-001" },
        data: expect.objectContaining({
          status: "COMPLETED",
          completedAt: expect.any(Date)
        })
      })
    );

    expect(transaction.actionLifecycleTransition.create).toHaveBeenCalledOnce();
    expect(orchestrator.previewTransition).toHaveBeenCalledOnce();
    expect(auditService.recordInTransaction).toHaveBeenCalledOnce();

    const auditCall = vi.mocked(
      auditService.recordInTransaction
    ).mock.calls[0];

    expect(auditCall?.[0]).toBe(transaction);
  });

  it("retries a Prisma serialization conflict and succeeds on the next attempt", async () => {
    const {
      service,
      db,
      transaction,
      auditService
    } = createTransactionHarness();

    const serializationError =
      new Prisma.PrismaClientKnownRequestError(
        "Serialization conflict",
        {
          code: "P2034",
          clientVersion: "6.12.0"
        }
      );

    let attempts = 0;

    const retryRunner = vi.fn(
      async (
        callback: (tx: never) => Promise<unknown>,
        _options: unknown
      ) => {
        attempts += 1;

        if (attempts === 1) {
          throw serializationError;
        }

        return callback(transaction as never);
      }
    );

    (
      db as unknown as {
        $transaction: typeof retryRunner
      }
    ).$transaction = retryRunner;

    const result = await service.recordTransition(
      createRequest({
        nextStatus: "COMPLETED",
        principal: adminPrincipal
      })
    );

    expect(result).toMatchObject({
      success: true,
      message: "Action status updated.",
      replayed: false
    });

    expect(retryRunner).toHaveBeenCalledTimes(2);
    expect(transaction.actionLifecycleTransition.create).toHaveBeenCalledOnce();
    expect(auditService.recordInTransaction).toHaveBeenCalledOnce();
  });

  it("propagates an audit persistence failure", async () => {
    const {
      service,
      transaction,
      auditService
    } = createTransactionHarness();

    const auditError = new Error("Audit persistence unavailable");

    vi.mocked(auditService.recordInTransaction)
      .mockRejectedValue(auditError);

    await expect(
      service.recordTransition(
        createRequest({
          nextStatus: "COMPLETED",
          principal: adminPrincipal
        })
      )
    ).rejects.toBe(auditError);

    expect(transaction.residentAction.update).toHaveBeenCalledOnce();
    expect(transaction.actionLifecycleTransition.create).toHaveBeenCalledOnce();
    expect(auditService.recordInTransaction).toHaveBeenCalledOnce();
  });

  it("stops after four serialization-conflict attempts", async () => {
    const {
      service,
      db
    } = createTransactionHarness();

    const serializationError =
      new Prisma.PrismaClientKnownRequestError(
        "Serialization conflict",
        {
          code: "P2034",
          clientVersion: "6.12.0"
        }
      );

    const retryRunner = vi.fn().mockRejectedValue(serializationError);

    (
      db as unknown as {
        $transaction: typeof retryRunner
      }
    ).$transaction = retryRunner;

    await expect(
      service.recordTransition(
        createRequest({
          nextStatus: "COMPLETED",
          principal: adminPrincipal
        })
      )
    ).rejects.toBe(serializationError);

    expect(retryRunner).toHaveBeenCalledTimes(4);
  });

});
