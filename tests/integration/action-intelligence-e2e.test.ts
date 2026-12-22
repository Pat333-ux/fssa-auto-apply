/**
 * BEAST 3.0 — Action Intelligence End-to-End Integration Tests
 *
 * File:
 * tests/integration/action-intelligence-e2e.test.ts
 *
 * Purpose:
 * Tests the integration contracts for event processing, durable persistence,
 * and security decisions.
 *
 * Run with the repository's configured test runner after checking its
 * TypeScript and test configuration.
 */

import { describe, expect, it, vi } from "vitest";

import {
  ActionEventProcessor,
  type ActionEventEnvelope,
  type ActionEventRepositoryPort,
  type ActionEventRuntimePort,
} from "../../src/intelligence/action-engine/runtime/action-event-processor";

import {
  ActionPersistenceAdapter,
  type ActionPersistenceCommand,
  type ActionPersistenceOutcome,
  type ActionPersistencePort,
} from "../../src/intelligence/action-engine/runtime/action-persistence.adapter";

import {
  ActionSecurityIntegration,
  type ActionSecurityPrincipal,
} from "../../src/intelligence/action-engine/runtime/action-security.integration";

const now = new Date("2026-12-22T14:00:00.000Z");

function createEvent(): ActionEventEnvelope {
  return {
    eventId: "event-test-001",
    idempotencyKey: "idempotency-test-001",
    correlationId: "correlation-test-001",
    eventType: "APPLICATION_SUBMITTED",
    eventVersion: "1.0",
    occurredAt: now.toISOString(),
    payload: {
      applicationReference: "APP-TEST-001",
    },
  };
}

function createPersistenceCommand(): ActionPersistenceCommand {
  return {
    eventId: "event-test-001",
    idempotencyKey: "idempotency-test-001",
    correlationId: "correlation-test-001",
    occurredAt: now.toISOString(),
    sourceSystem: "fssa-auto-apply",
    actions: [
      {
        actionId: "action-test-001",
        residentReference: "resident-ref-test",
        caseReference: "case-ref-test",
        category: "APPLICATION_FOLLOW_UP",
        priority: "HIGH",
        status: "RECOMMENDED",
        title: "Review submitted application",
        description: "An application event requires review.",
        recommendedAction: "Review application status.",
        source: {
          system: "fssa-auto-apply",
          eventId: "event-test-001",
          eventType: "APPLICATION_SUBMITTED",
          eventVersion: "1.0",
        },
        requiresHumanReview: true,
      },
    ],
    recommendations: [
      {
        recommendationId: "recommendation-test-001",
        actionId: "action-test-001",
        recommendationType: "CASE_REVIEW",
        explanation: "Application review is recommended.",
        confidence: 0.95,
        rulesetVersion: "test-ruleset-1",
      },
    ],
    lifecycleTransitions: [
      {
        transitionId: "transition-test-001",
        actionId: "action-test-001",
        fromStatus: null,
        toStatus: "RECOMMENDED",
        reason: "Action recommendation generated.",
        occurredAt: now.toISOString(),
        actorReference: "system",
      },
    ],
    auditEvents: [
      {
        auditEventId: "audit-test-001",
        actionId: "action-test-001",
        eventType: "ACTION_RECOMMENDED",
        occurredAt: now.toISOString(),
        actorReference: "system",
        reason: "Initial recommendation.",
        correlationId: "correlation-test-001",
      },
    ],
  };
}

function createEventRepository(): ActionEventRepositoryPort {
  let completed = false;
  let attempts = 0;

  return {
    claim: vi.fn(async (event) => {
      attempts += 1;

      if (completed) {
        return { status: "DUPLICATE" as const };
      }

      return {
        status: "CLAIMED" as const,
        claim: {
          eventId: event.eventId,
          idempotencyKey: event.idempotencyKey,
          leaseToken: `lease-${attempts}`,
          attempt: attempts,
        },
      };
    }),

    complete: vi.fn(async () => {
      completed = true;
    }),

    scheduleRetry: vi.fn(async () => undefined),

    fail: vi.fn(async () => {
      completed = true;
    }),
  };
}

function createPersistencePort(): ActionPersistencePort {
  const persistedEvents = new Set<string>();

  return {
    persistAtomically: vi.fn(
      async (
        command: ActionPersistenceCommand
      ): Promise<ActionPersistenceOutcome> => {
        if (persistedEvents.has(command.eventId)) {
          return {
            status: "DUPLICATE",
            eventId: command.eventId,
            actionIds: command.actions.map((action) => action.actionId),
            persistedAt: now.toISOString(),
          };
        }

        persistedEvents.add(command.eventId);

        return {
          status: "CREATED",
          eventId: command.eventId,
          actionIds: command.actions.map((action) => action.actionId),
          persistedAt: now.toISOString(),
        };
      }
    ),
  };
}

function createPrincipal(
  roles: ActionSecurityPrincipal["roles"]
): ActionSecurityPrincipal {
  return {
    subject: "subject-test-001",
    issuer: "beast-test-issuer",
    audience: "beast-test-api",
    expiresAt: Math.floor(now.getTime() / 1000) + 3600,
    roles,
  };
}

describe("Action Intelligence end-to-end integration", () => {
  it("processes an incoming FSSA event and records its completion", async () => {
    const event = createEvent();
    const eventRepository = createEventRepository();

    const runtime: ActionEventRuntimePort = {
      handle: vi.fn(async () => ({
        status: "PROCESSED" as const,
        actionIds: ["action-test-001"],
      })),
    };

    const processor = new ActionEventProcessor({
      runtime,
      repository: eventRepository,
      clock: () => now.getTime(),
    });

    const result = await processor.process(event);

    expect(result.status).toBe("PROCESSED");
    expect(result.actionIds).toContain("action-test-001");
    expect(runtime.handle).toHaveBeenCalledTimes(1);
    expect(eventRepository.complete).toHaveBeenCalledTimes(1);
  });

  it("does not process an event already recorded as complete", async () => {
    const event = createEvent();
    const eventRepository = createEventRepository();

    const runtime: ActionEventRuntimePort = {
      handle: vi.fn(async () => ({
        status: "PROCESSED" as const,
        actionIds: [],
      })),
    };

    const processor = new ActionEventProcessor({
      runtime,
      repository: eventRepository,
      clock: () => now.getTime(),
    });

    await processor.process(event);
    const secondResult = await processor.process(event);

    expect(secondResult.status).toBe("DUPLICATE");
    expect(runtime.handle).toHaveBeenCalledTimes(1);
  });

  it("persists actions, recommendations, transitions, and audit events", async () => {
    const port = createPersistencePort();
    const adapter = new ActionPersistenceAdapter(port);

    const result = await adapter.persist(createPersistenceCommand());

    expect(result.status).toBe("CREATED");
    expect(result.actionIds).toContain("action-test-001");
    expect(port.persistAtomically).toHaveBeenCalledTimes(1);
  });

  it("recognizes duplicate persistence requests", async () => {
    const port = createPersistencePort();
    const adapter = new ActionPersistenceAdapter(port);
    const command = createPersistenceCommand();

    const first = await adapter.persist(command);
    const second = await adapter.persist(command);

    expect(first.status).toBe("CREATED");
    expect(second.status).toBe("DUPLICATE");
  });

  it("allows a resident to access an owned action", async () => {
    const principal = createPrincipal(["RESIDENT"]);

    const security = new ActionSecurityIntegration({
      authentication: {
        authenticate: vi.fn(async () => principal),
      },
      authorization: {
        authorize: vi.fn(async () => true),
      },
      ownership: {
        ownsResidentReference: vi.fn(async () => true),
      },
      clock: () => now.getTime(),
    });

    const result = await security.evaluate(
      {},
      "ACTION_READ",
      { residentReference: "resident-ref-test" },
      "correlation-test-001"
    );

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("AUTHORIZED");
  });

  it("denies a resident access to another resident's action", async () => {
    const principal = createPrincipal(["RESIDENT"]);

    const security = new ActionSecurityIntegration({
      authentication: {
        authenticate: vi.fn(async () => principal),
      },
      authorization: {
        authorize: vi.fn(async () => true),
      },
      ownership: {
        ownsResidentReference: vi.fn(async () => false),
      },
      clock: () => now.getTime(),
    });

    const result = await security.evaluate(
      {},
      "ACTION_READ",
      { residentReference: "different-resident-reference" },
      "correlation-test-002"
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("OWNERSHIP_DENIED");
  });

  it("fails closed when authentication is unavailable", async () => {
    const security = new ActionSecurityIntegration({
      authentication: {
        authenticate: vi.fn(async () => {
          throw new Error("Authentication provider unavailable");
        }),
      },
      authorization: {
        authorize: vi.fn(async () => true),
      },
      ownership: {
        ownsResidentReference: vi.fn(async () => true),
      },
      clock: () => now.getTime(),
    });

    const result = await security.evaluate(
      {},
      "ACTION_READ",
      { residentReference: "resident-ref-test" },
      "correlation-test-003"
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("SECURITY_CHECK_FAILED");
  });

  it("rejects an expired principal", async () => {
    const expiredPrincipal: ActionSecurityPrincipal = {
      ...createPrincipal(["RESIDENT"]),
      expiresAt: Math.floor(now.getTime() / 1000) - 60,
    };

    const security = new ActionSecurityIntegration({
      authentication: {
        authenticate: vi.fn(async () => expiredPrincipal),
      },
      authorization: {
        authorize: vi.fn(async () => true),
      },
      ownership: {
        ownsResidentReference: vi.fn(async () => true),
      },
      clock: () => now.getTime(),
    });

    const result = await security.evaluate(
      {},
      "ACTION_READ",
      { residentReference: "resident-ref-test" },
      "correlation-test-004"
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("INVALID_PRINCIPAL");
  });
});
