
import { describe, expect, it } from "vitest";

import { ActionOrchestrator } from "../../../src/intelligence/action-engine/action-orchestrator";
import type {
  ActionCategory,
  IntelligenceSourceType,
  ResidentAction,
} from "../../../src/intelligence/action-engine/types";

const HMAC_SECRET = "test-only-secret-for-action-audit-32";

function createAction(
  overrides: Partial<ResidentAction> = {},
): ResidentAction {
  const now = new Date();
  const dueAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  return {
    id: "action-test-001",
    residentId: "resident-test-001",
    title: "Submit requested documentation",
    description: "Provide the documents requested for the benefits application.",
    category: "DOCUMENTATION" as ActionCategory,
    status: "DETECTED",
    priority: "NORMAL",
    source: {
      sourceType: "AGENCY_NOTICE" as IntelligenceSourceType,
      sourceId: "notice-test-001",
      description: "Test agency notice",
    },
    deadline: {
      dueAt: dueAt.toISOString(),
      confirmed: true,
      timezone: "America/Indiana/Indianapolis",
    },
    requiresHumanReview: false,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...overrides,
  };
}

function createOrchestrator(): ActionOrchestrator {
  return new ActionOrchestrator({
    rulesetVersion: "2.0.0",
    audit: {
      hmacSecret: HMAC_SECRET,
      maxRecordsPerAction: 100,
    },
  });
}

describe("ActionOrchestrator", () => {
  it("processes a valid action and produces a recommendation", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const result = orchestrator.process(action);

    expect(result.success).toBe(true);
    expect(result.action).toBeDefined();
    expect(result.recommendation).toBeDefined();
    expect(result.errors).toHaveLength(0);
  });

  it("records audit events for a successfully processed action", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const result = orchestrator.process(action);

    expect(result.success).toBe(true);

    const auditRecords = orchestrator.getAuditEngine().getByAction(action.id);

    expect(auditRecords.length).toBeGreaterThanOrEqual(3);
    expect(
      auditRecords.some((record) => record.event.eventType === "ACTION_DETECTED"),
    ).toBe(true);
  });

  it("assigns critical priority to a confirmed deadline within 24 hours", () => {
    const orchestrator = createOrchestrator();
    const action = createAction({
      deadline: {
        dueAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        confirmed: true,
        timezone: "America/Indiana/Indianapolis",
      },
    });

    const result = orchestrator.process(action);

    expect(result.success).toBe(true);
    expect(result.action?.priority).toBe("CRITICAL");
    expect(result.action?.requiresHumanReview).toBe(true);
  });

  it("does not record audit events when validation fails", () => {
    const orchestrator = createOrchestrator();
    const action = createAction({
      id: "",
      title: "",
    });

    const result = orchestrator.process(action);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(
      orchestrator.getAuditEngine().getAll(),
    ).toHaveLength(0);
  });

  it("maintains a verifiable audit chain after processing", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const result = orchestrator.process(action);

    expect(result.success).toBe(true);
    expect(
      orchestrator.getAuditEngine().verifyChain(action.id),
    ).toBe(true);
  });

  it("allows a valid transition to pending review and records it", () => {
    const orchestrator = createOrchestrator();
    const action = createAction({
      deadline: {
        dueAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        confirmed: true,
        timezone: "America/Indiana/Indianapolis",
      },
    });

    const processed = orchestrator.process(action);

    expect(processed.success).toBe(true);

    const transitionResult = orchestrator.transition({
      action: processed.action!,
      toStatus: "PENDING_REVIEW",
      actorId: "operator-test-001",
      actorType: "OPERATOR",
      reason: "Escalated for human review",
    });

    expect(transitionResult.success).toBe(true);
    expect(transitionResult.action?.status).toBe("PENDING_REVIEW");

    const records = orchestrator.getAuditEngine().getByAction(action.id);
    expect(records.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects an invalid status transition without changing the action", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const processed = orchestrator.process(action);

    expect(processed.success).toBe(true);

    const transitionResult = orchestrator.transition({
      action: processed.action!,
      toStatus: "COMPLETED",
      actorId: "operator-test-001",
      actorType: "OPERATOR",
      reason: "Attempt invalid direct completion",
    });

    expect(transitionResult.success).toBe(false);
    expect(transitionResult.action?.status).toBe("DETECTED");
  });
});
