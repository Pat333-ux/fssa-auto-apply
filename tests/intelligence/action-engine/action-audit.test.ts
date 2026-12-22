
import { describe, expect, it } from "vitest";

import { ActionAuditEngine } from "../../../src/intelligence/action-engine/action-audit";
import type { ActionAuditEvent } from "../../../src/intelligence/action-engine/types";

const HMAC_SECRET = "test-only-secret-for-action-audit-32";

function createAuditEngine(maxRecordsPerAction = 100): ActionAuditEngine {
  return new ActionAuditEngine({
    hmacSecret: HMAC_SECRET,
    maxRecordsPerAction,
  });
}

function createEvent(
  overrides: Partial<ActionAuditEvent> = {},
): ActionAuditEvent {
  return {
    eventId: "event-test-001",
    actionId: "action-test-001",
    eventType: "ACTION_DETECTED",
    actorId: "system-test",
    actorType: "SYSTEM",
    occurredAt: new Date().toISOString(),
    reason: "Action detected by the intelligence engine",
    metadata: {
      source: "automated-test",
      rulesetVersion: "2.0.0",
    },
    ...overrides,
  } as ActionAuditEvent;
}

describe("ActionAuditEngine", () => {
  it("records an audit event", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    const records = audit.getAll();

    expect(records).toHaveLength(1);
    expect(records[0].event.actionId).toBe("action-test-001");
    expect(records[0].event.eventType).toBe("ACTION_DETECTED");
  });

  it("retrieves events for a specific action", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    audit.record(
      createEvent({
        eventId: "event-test-002",
        actionId: "action-test-002",
      }),
    );

    const records = audit.getByAction("action-test-001");

    expect(records).toHaveLength(1);
    expect(records[0].event.actionId).toBe("action-test-001");
  });

  it("maintains a valid integrity chain after multiple events", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    audit.record(
      createEvent({
        eventId: "event-test-002",
        eventType: "ACTION_PRIORITY_ASSESSED",
      }),
    );

    audit.record(
      createEvent({
        eventId: "event-test-003",
        eventType: "ACTION_RECOMMENDED",
      }),
    );

    expect(audit.verifyChain("action-test-001")).toBe(true);
  });

  it("maintains separate verifiable histories for different actions", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    audit.record(
      createEvent({
        eventId: "event-test-002",
        actionId: "action-test-002",
      }),
    );

    expect(audit.verifyChain("action-test-001")).toBe(true);
    expect(audit.verifyChain("action-test-002")).toBe(true);
  });

  it("rejects duplicate event identifiers", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    expect(() => audit.record(createEvent())).toThrow();
  });

  it("enforces the configured per-action record limit", () => {
    const audit = createAuditEngine(2);

    audit.record(createEvent());

    audit.record(
      createEvent({
        eventId: "event-test-002",
        eventType: "ACTION_PRIORITY_ASSESSED",
      }),
    );

    expect(() =>
      audit.record(
        createEvent({
          eventId: "event-test-003",
          eventType: "ACTION_RECOMMENDED",
        }),
      ),
    ).toThrow();

    expect(audit.getByAction("action-test-001")).toHaveLength(2);
  });

  it("returns an empty history for an unknown action", () => {
    const audit = createAuditEngine();

    expect(audit.getByAction("unknown-action")).toHaveLength(0);
  });

  it("assigns increasing sequence numbers to recorded events", () => {
    const audit = createAuditEngine();

    audit.record(createEvent());

    audit.record(
      createEvent({
        eventId: "event-test-002",
        eventType: "ACTION_PRIORITY_ASSESSED",
      }),
    );

    const records = audit.getAll();

    expect(records[1].sequence).toBeGreaterThan(records[0].sequence);
  });
});
