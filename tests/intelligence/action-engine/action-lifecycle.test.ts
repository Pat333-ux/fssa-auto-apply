
import { describe, expect, it } from "vitest";

import {
  ActionLifecycleManager
} from "../../../../src/intelligence/action-engine/action-lifecycle";

import type {
  ResidentAction
} from "../../../../src/intelligence/action-engine/types";

const manager = new ActionLifecycleManager();

function createAction(
  overrides: Partial<ResidentAction> = {}
): ResidentAction {
  return {
    actionId: "action-001",
    schemaVersion: "1.0.0",
    residentReference: "resident-001",
    category: "APPLICATION",
    priority: "NORMAL",
    status: "DETECTED",
    title: "Application follow-up",
    description: "Application requires attention",
    recommendedAction: "Review application",
    source: {
      sourceId: "source-001",
      sourceType: "APPLICATION_EVENT",
      sourceReference: "application-001",
      receivedAt: "2026-12-22T12:00:00.000Z"
    },
    requiresHumanReview: false,
    createdAt: "2026-12-22T12:00:00.000Z",
    updatedAt: "2026-12-22T12:00:00.000Z",
    ...overrides
  };
}

describe("ActionLifecycleManager", () => {
  const now = new Date("2026-12-22T12:00:00.000Z");

  it("moves detected actions to pending review", () => {
    const action = createAction();

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "PENDING_REVIEW",
        actorType: "SYSTEM"
      },
      now
    );

    expect(result.success).toBe(true);
    expect(result.action.status).toBe("PENDING_REVIEW");
    expect(result.auditEvent?.eventType).toBe(
      "HUMAN_REVIEW_REQUESTED"
    );
  });

  it("rejects invalid state transitions", () => {
    const action = createAction();

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "COMPLETED",
        actorType: "OPERATOR"
      },
      now
    );

    expect(result.success).toBe(false);
    expect(result.error).toContain(
      "is not permitted"
    );
  });

  it("requires operator approval for protected actions", () => {
    const action = createAction({
      status: "PENDING_REVIEW",
      requiresHumanReview: true
    });

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "APPROVED",
        actorType: "SYSTEM"
      },
      now
    );

    expect(result.success).toBe(false);
    expect(result.error).toContain(
      "Human operator approval is required"
    );
  });

  it("allows operator approval for protected actions", () => {
    const action = createAction({
      status: "PENDING_REVIEW",
      requiresHumanReview: true
    });

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "APPROVED",
        actorType: "OPERATOR",
        actorReference: "operator-001"
      },
      now
    );

    expect(result.success).toBe(true);
    expect(result.action.status).toBe("APPROVED");
  });

  it("requires a reason when dismissing an action", () => {
    const action = createAction();

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "DISMISSED",
        actorType: "OPERATOR"
      },
      now
    );

    expect(result.success).toBe(false);
    expect(result.error).toContain(
      "documented reason"
    );
  });

  it("records completion timestamps", () => {
    const action = createAction({
      status: "IN_PROGRESS"
    });

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "COMPLETED",
        actorType: "OPERATOR"
      },
      now
    );

    expect(result.success).toBe(true);
    expect(result.action.completedAt).toBe(
      now.toISOString()
    );
  });

  it("records dismissal timestamps", () => {
    const action = createAction();

    const result = manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "DISMISSED",
        actorType: "OPERATOR",
        reason: "Resident no longer needs assistance"
      },
      now
    );

    expect(result.success).toBe(true);
    expect(result.action.dismissedAt).toBe(
      now.toISOString()
    );
  });

  it("rejects mismatched action identifiers", () => {
    const action = createAction();

    const result = manager.transition(
      action,
      {
        actionId: "different-action",
        targetStatus: "PENDING_REVIEW",
        actorType: "SYSTEM"
      },
      now
    );

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      "Action identifier mismatch"
    );
  });

  it("does not modify the original action", () => {
    const action = createAction();

    manager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus: "PENDING_REVIEW",
        actorType: "SYSTEM"
      },
      now
    );

    expect(action.status).toBe("DETECTED");
  });

  it("returns no transitions for completed actions", () => {
    expect(
      manager.getAllowedTransitions("COMPLETED")
    ).toEqual([]);
  });
});
