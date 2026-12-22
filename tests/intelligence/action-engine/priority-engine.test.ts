
import { describe, expect, it } from "vitest";

import {
  PriorityEngine
} from "../../../../src/intelligence/action-engine/priority-engine";

import type {
  ResidentAction
} from "../../../../src/intelligence/action-engine/types";

const engine = new PriorityEngine();

function createAction(
  overrides: Partial<ResidentAction> = {}
): ResidentAction {
  return {
    actionId: "action-001",
    schemaVersion: "1.0.0",
    residentReference: "resident-001",
    category: "APPLICATION",
    priority: "LOW",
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

describe("PriorityEngine", () => {
  const now = new Date("2026-12-22T12:00:00.000Z");

  it("classifies a confirmed deadline within 24 hours as critical", () => {
    const action = createAction({
      deadline: {
        dueAt: "2026-12-22T18:00:00.000Z",
        detectedAt: "2026-12-22T12:00:00.000Z",
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: true
      }
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("CRITICAL");
    expect(result.requiresHumanReview).toBe(true);
  });

  it("classifies an approaching deadline as high", () => {
    const action = createAction({
      deadline: {
        dueAt: "2026-12-24T12:00:00.000Z",
        detectedAt: "2026-12-22T12:00:00.000Z",
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: true
      }
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("HIGH");
  });

  it("classifies a deadline within seven days as normal", () => {
    const action = createAction({
      deadline: {
        dueAt: "2026-12-26T12:00:00.000Z",
        detectedAt: "2026-12-22T12:00:00.000Z",
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: true
      }
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("NORMAL");
  });

  it("flags redetermination actions for attention", () => {
    const action = createAction({
      category: "REDETERMINATION"
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("NORMAL");
    expect(result.reasonCodes).toContain(
      "REDETERMINATION_REQUIRES_ATTENTION"
    );
  });

  it("flags agency notices for attention", () => {
    const action = createAction({
      category: "AGENCY_NOTICE"
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("NORMAL");
  });

  it("does not classify unconfirmed 24-hour deadlines as critical", () => {
    const action = createAction({
      deadline: {
        dueAt: "2026-12-22T18:00:00.000Z",
        detectedAt: "2026-12-22T12:00:00.000Z",
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: false
      }
    });

    const result = engine.assess(action, now);

    expect(result.priority).toBe("HIGH");
  });

  it("rejects invalid deadline timestamps", () => {
    const action = createAction({
      deadline: {
        dueAt: "not-a-date",
        detectedAt: "2026-12-22T12:00:00.000Z",
        timezone: "America/Indiana/Indianapolis",
        isConfirmed: true
      }
    });

    expect(() => engine.assess(action, now)).toThrow(
      "Invalid action deadline"
    );
  });

  it("produces deterministic results for identical inputs", () => {
    const action = createAction();

    const first = engine.assess(action, now);
    const second = engine.assess(action, now);

    expect(first).toEqual(second);
  });

  it("rejects incorrectly ordered priority thresholds", () => {
    expect(
      () =>
        new PriorityEngine({
          criticalDeadlineHours: 72,
          highDeadlineHours: 24
        })
    ).toThrow(
      "Priority thresholds must increase in severity order"
    );
  });
});
