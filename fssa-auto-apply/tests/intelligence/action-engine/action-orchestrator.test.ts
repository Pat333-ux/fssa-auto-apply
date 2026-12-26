```typescript
import { describe, expect, it } from "vitest";

import { ActionOrchestrator } from "../../../src/intelligence/action-engine/action-orchestrator";
import type { ResidentAction } from "../../../src/intelligence/action-engine/types";

const HMAC_SECRET = "test-only-secret-for-action-audit-32";

function createAction(
  overrides: Partial<ResidentAction> = {},
): ResidentAction {
  const now = new Date();
  const dueAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  return {
    actionId: "action-test-001",
    schemaVersion: "1.0.0",
    residentReference: "resident-test-001",
    title: "Submit requested documentation",
    description:
      "Provide the documents requested for the benefits application.",
    recommendedAction:
      "Review the agency notice and submit the requested documents.",
    category: "DOCUMENTATION",
    status: "DETECTED",
    priority: "NORMAL",
    source: {
      sourceId: "notice-test-001",
      sourceType: "AGENCY_NOTICE",
      sourceReference: "test-agency-notice-001",
      receivedAt: now.toISOString(),
    },
    deadline: {
      dueAt: dueAt.toISOString(),
      detectedAt: now.toISOString(),
      timezone: "America/Indiana/Indianapolis",
      isConfirmed: true,
      confirmationSource: "TEST_FIXTURE",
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

    const result = orchestrator.process({ action });

    expect(result.success).toBe(true);
    expect(result.action).toBeDefined();
    expect(result.recommendation).toBeDefined();
    expect(result.errors).toHaveLength(0);
  });

  it("records audit events for a successfully processed action", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const result = orchestrator.process({ action });

    expect(result.success).toBe(true);

    const auditRecords = orchestrator.getAuditHistory(action.actionId);

    expect(auditRecords.length).toBeGreaterThanOrEqual(3);
    expect(
      auditRecords.some(
        (record) => record.event.eventType === "ACTION_DETECTED",
      ),
    ).toBe(true);
  });

  it("assigns critical priority to a confirmed deadline within 24 hours", () => {
    const now = new Date();

    const action = createAction({
      deadline: {
        dueAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
        detectedAt: now.toISOString(),
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: true,
        confirmationSource: "TEST_FIXTURE",
      },
    });

    const orchestrator = createOrchestrator();
    const result = orchestrator.process({ action }, now);

    expect(result.success).toBe(true);
    expect(result.action?.priority).toBe("CRITICAL");
    expect(result.action?.requiresHumanReview).toBe(true);
  });

  it("does not record audit events when validation fails", () => {
    const orchestrator = createOrchestrator();

    const action = createAction({
      actionId: "",
      title: "",
    });

    const result = orchestrator.process({ action });

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(orchestrator.getAuditHistory("")).toHaveLength(0);
  });

  it("maintains a verifiable audit chain after processing", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const result = orchestrator.process({ action });

    expect(result.success).toBe(true);
    expect(orchestrator.verifyAuditChain().valid).toBe(true);
  });

  it("allows a valid transition to pending review and records it", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const processed = orchestrator.process({ action });

    expect(processed.success).toBe(true);
    expect(processed.action).toBeDefined();

    const transitionResult = orchestrator.transition(
      processed.action!,
      "PENDING_REVIEW",
      "OPERATOR",
      "operator-test-001",
      "Escalated for human review",
    );

    expect(transitionResult.success).toBe(true);
    expect(transitionResult.action?.status).toBe("PENDING_REVIEW");

    const records = orchestrator.getAuditHistory(action.actionId);

    expect(records.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects an invalid status transition without changing the action", () => {
    const orchestrator = createOrchestrator();
    const action = createAction();

    const processed = orchestrator.process({ action });

    expect(processed.success).toBe(true);
    expect(processed.action).toBeDefined();

    const transitionResult = orchestrator.transition(
      processed.action!,
      "COMPLETED",
      "OPERATOR",
      "operator-test-001",
      "Attempt invalid direct completion",
    );

    expect(transitionResult.success).toBe(false);
    expect(transitionResult.action?.status).toBe("DETECTED");
  });
});
```
