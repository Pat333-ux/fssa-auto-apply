import { describe, expect, it, vi } from "vitest";

import {
  createFssaWorkerProcessor,
  getAuditIntegrityHealth,
  getWorkerExecutionHealth,
  getQueueHealth,
  QueueStallTracker,
  WorkerExecutionTracker
} from "../src/worker.js";

describe("FSSA worker dispatcher", () => {
  it("routes deadline jobs only to the deadline scanner", async () => {
    const runDeadlineScan = vi.fn().mockResolvedValue({
      overdueCount: 2
    });
    const verifyAuditIntegrity = vi.fn();

    const processor = createFssaWorkerProcessor({
      runDeadlineScan,
      verifyAuditIntegrity
    });

    await expect(
      processor({ name: "scan-deadlines" })
    ).resolves.toEqual({ overdueCount: 2 });

    expect(runDeadlineScan).toHaveBeenCalledOnce();
    expect(verifyAuditIntegrity).not.toHaveBeenCalled();
  });

  it("routes audit jobs only to the audit verifier", async () => {
    const runDeadlineScan = vi.fn();
    const verifyAuditIntegrity = vi.fn().mockResolvedValue({
      status: "HEALTHY",
      valid: true
    });

    const processor = createFssaWorkerProcessor({
      runDeadlineScan,
      verifyAuditIntegrity
    });

    await expect(
      processor({ name: "verify-audit-integrity" })
    ).resolves.toEqual({
      status: "HEALTHY",
      valid: true
    });

    expect(verifyAuditIntegrity).toHaveBeenCalledOnce();
    expect(runDeadlineScan).not.toHaveBeenCalled();
  });

  it("rejects unknown job names without invoking either operation", async () => {
    const runDeadlineScan = vi.fn();
    const verifyAuditIntegrity = vi.fn();

    const processor = createFssaWorkerProcessor({
      runDeadlineScan,
      verifyAuditIntegrity
    });

    await expect(
      processor({ name: "unexpected-job" })
    ).rejects.toThrow("Unsupported FSSA worker job: unexpected-job");

    expect(runDeadlineScan).not.toHaveBeenCalled();
    expect(verifyAuditIntegrity).not.toHaveBeenCalled();
  });

  it("propagates audit verifier failures without running deadline scanning", async () => {
    const runDeadlineScan = vi.fn();
    const verifyAuditIntegrity = vi.fn().mockRejectedValue(
      new Error("verification dependency failed")
    );

    const processor = createFssaWorkerProcessor({
      runDeadlineScan,
      verifyAuditIntegrity
    });

    await expect(
      processor({ name: "verify-audit-integrity" })
    ).rejects.toThrow("verification dependency failed");

    expect(verifyAuditIntegrity).toHaveBeenCalledOnce();
    expect(runDeadlineScan).not.toHaveBeenCalled();
  });
});


describe("FSSA audit integrity health freshness", () => {
  const checkedAt = "2026-12-30T14:00:00.000Z";
  const checkedAtMs = Date.parse(checkedAt);

  const healthyResult = {
    status: "HEALTHY" as const,
    valid: true,
    checkedAt,
    durationMs: 25,
    totalRecords: 10,
    verifiedRecords: 10
  };

  it("reports UNKNOWN before the first verification", () => {
    expect(getAuditIntegrityHealth(undefined, checkedAtMs))
      .toMatchObject({
        status: "UNKNOWN",
        valid: false,
        stale: true
      });
  });

  it("reports a recent valid verification as healthy", () => {
    expect(getAuditIntegrityHealth(
      healthyResult,
      checkedAtMs + 5 * 60 * 1000
    )).toMatchObject({
      status: "HEALTHY",
      valid: true,
      stale: false,
      totalRecords: 10,
      verifiedRecords: 10
    });
  });

  it("reports verification as stale after ten minutes", () => {
    expect(getAuditIntegrityHealth(
      healthyResult,
      checkedAtMs + 10 * 60 * 1000 + 1
    )).toMatchObject({
      status: "STALE",
      valid: false,
      stale: true
    });
  });

  it("preserves degraded integrity results", () => {
    const degraded = {
      ...healthyResult,
      status: "DEGRADED" as const,
      valid: false,
      failedSequence: 7,
      failureCategory: "HMAC_INTEGRITY_FAILURE" as const
    };

    expect(getAuditIntegrityHealth(degraded, checkedAtMs))
      .toMatchObject({
        status: "DEGRADED",
        valid: false,
        stale: false,
        failedSequence: 7,
        failureCategory: "HMAC_INTEGRITY_FAILURE"
      });
  });

  it("treats invalid or future timestamps as stale", () => {
    expect(getAuditIntegrityHealth(
      { ...healthyResult, checkedAt: "invalid-date" },
      checkedAtMs
    ).status).toBe("STALE");

    expect(getAuditIntegrityHealth(
      healthyResult,
      checkedAtMs - 1
    ).status).toBe("STALE");
  });
});


describe("FSSA worker execution tracking", () => {
  const start = new Date("2026-12-30T14:00:00.000Z");

  it("records successful execution and timestamps", async () => {
    const clock = vi.fn()
      .mockReturnValueOnce(start)
      .mockReturnValueOnce(new Date(start.getTime() + 1000));

    const tracker = new WorkerExecutionTracker(clock);
    const processor = createFssaWorkerProcessor({
      runDeadlineScan: vi.fn().mockResolvedValue({ overdueCount: 3 }),
      verifyAuditIntegrity: vi.fn()
    }, tracker);

    await expect(
      processor({ name: "scan-deadlines" })
    ).resolves.toEqual({ overdueCount: 3 });

    expect(tracker.snapshot()["scan-deadlines"]).toMatchObject({
      lastAttemptAt: start.toISOString(),
      lastSuccessAt: new Date(start.getTime() + 1000).toISOString(),
      consecutiveFailures: 0,
      totalSuccesses: 1,
      totalFailures: 0,
      lastError: null
    });
  });

  it("records failures without exposing exception messages", async () => {
    const tracker = new WorkerExecutionTracker(() => start);
    const originalError = new Error("sensitive internal database detail");
    const processor = createFssaWorkerProcessor({
      runDeadlineScan: vi.fn().mockRejectedValue(originalError),
      verifyAuditIntegrity: vi.fn()
    }, tracker);

    await expect(
      processor({ name: "scan-deadlines" })
    ).rejects.toBe(originalError);

    expect(tracker.snapshot()["scan-deadlines"]).toMatchObject({
      consecutiveFailures: 1,
      totalSuccesses: 0,
      totalFailures: 1,
      lastError: "Job execution failed"
    });

    expect(
      JSON.stringify(tracker.snapshot())
    ).not.toContain("sensitive internal database detail");
  });

  it("resets consecutive failures after a successful retry", async () => {
    const tracker = new WorkerExecutionTracker(() => start);
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValueOnce({ recovered: true });

    const processor = createFssaWorkerProcessor({
      runDeadlineScan: operation,
      verifyAuditIntegrity: vi.fn()
    }, tracker);

    await expect(
      processor({ name: "scan-deadlines" })
    ).rejects.toThrow("temporary failure");

    await expect(
      processor({ name: "scan-deadlines" })
    ).resolves.toEqual({ recovered: true });

    expect(tracker.snapshot()["scan-deadlines"]).toMatchObject({
      consecutiveFailures: 0,
      totalSuccesses: 1,
      totalFailures: 1,
      lastError: null
    });
  });

  it("keeps metrics independent for each job type", async () => {
    const tracker = new WorkerExecutionTracker(() => start);
    const processor = createFssaWorkerProcessor({
      runDeadlineScan: vi.fn().mockResolvedValue("scan complete"),
      verifyAuditIntegrity: vi.fn().mockResolvedValue("audit complete")
    }, tracker);

    await processor({ name: "scan-deadlines" });
    await processor({ name: "verify-audit-integrity" });

    const snapshot = tracker.snapshot();

    expect(snapshot["scan-deadlines"].totalSuccesses).toBe(1);
    expect(snapshot["verify-audit-integrity"].totalSuccesses).toBe(1);
    expect(snapshot["scan-deadlines"].lastSuccessAt).toBe(start.toISOString());
    expect(snapshot["verify-audit-integrity"].lastSuccessAt).toBe(start.toISOString());
  });
});

describe("FSSA worker execution health", () => {
  const checkedAt = Date.parse("2026-12-30T14:00:00.000Z");

  function successfulSnapshot() {
    const tracker = new WorkerExecutionTracker(
      () => new Date(checkedAt)
    );

    return tracker;
  }

  it("reports UNKNOWN before either scheduled job succeeds", () => {
    const tracker = successfulSnapshot();

    expect(
      getWorkerExecutionHealth(tracker.snapshot(), checkedAt)
    ).toMatchObject({
      status: "UNKNOWN",
      healthy: false
    });
  });

  it("reports HEALTHY after both jobs succeed recently", async () => {
    const tracker = successfulSnapshot();

    await tracker.run("scan-deadlines", async () => undefined);
    await tracker.run("verify-audit-integrity", async () => undefined);

    expect(
      getWorkerExecutionHealth(tracker.snapshot(), checkedAt)
    ).toMatchObject({
      status: "HEALTHY",
      healthy: true
    });
  });

  it("reports DEGRADED when a job has consecutive failures", async () => {
    const tracker = successfulSnapshot();

    await tracker.run("scan-deadlines", async () => undefined);
    await tracker.run("verify-audit-integrity", async () => undefined);

    await expect(
      tracker.run("scan-deadlines", async () => {
        throw new Error("job failure");
      })
    ).rejects.toThrow("job failure");

    expect(
      getWorkerExecutionHealth(tracker.snapshot(), checkedAt)
    ).toMatchObject({
      status: "DEGRADED",
      healthy: false
    });
  });

  it("reports STALE when successful execution is older than ten minutes", async () => {
    const tracker = successfulSnapshot();

    await tracker.run("scan-deadlines", async () => undefined);
    await tracker.run("verify-audit-integrity", async () => undefined);

    const tenMinutesAndOneMs = checkedAt + 10 * 60 * 1000 + 1;

    expect(
      getWorkerExecutionHealth(
        tracker.snapshot(),
        tenMinutesAndOneMs
      )
    ).toMatchObject({
      status: "STALE",
      healthy: false
    });
  });
});


describe("FSSA queue health", () => {
  const healthyCounts = {
    waiting: 0,
    active: 0,
    delayed: 0,
    failed: 0
  };

  it("reports HEALTHY when there are no failed or stalled jobs", () => {
    const tracker = new QueueStallTracker();

    expect(
      getQueueHealth(healthyCounts, tracker.snapshot())
    ).toMatchObject({
      status: "HEALTHY",
      healthy: true,
      queue: healthyCounts,
      stalled: {
        totalStalled: 0,
        lastStalledAt: null
      }
    });
  });

  it("allows waiting, active, and delayed jobs", () => {
    const tracker = new QueueStallTracker();

    const result = getQueueHealth({
      waiting: 3,
      active: 1,
      delayed: 2,
      failed: 0
    }, tracker.snapshot());

    expect(result.status).toBe("HEALTHY");
    expect(result.healthy).toBe(true);
  });

  it("reports DEGRADED when failed jobs exist", () => {
    const tracker = new QueueStallTracker();

    const result = getQueueHealth({
      ...healthyCounts,
      failed: 1
    }, tracker.snapshot());

    expect(result.status).toBe("DEGRADED");
    expect(result.healthy).toBe(false);
  });

  it("tracks stalled events and reports DEGRADED", () => {
    const tracker = new QueueStallTracker();
    const stalledAt = new Date("2026-12-30T14:00:00.000Z");

    tracker.recordStalled(stalledAt);

    expect(tracker.snapshot()).toEqual({
      totalStalled: 1,
      lastStalledAt: stalledAt.toISOString()
    });

    const result = getQueueHealth(
      healthyCounts,
      tracker.snapshot()
    );

    expect(result.status).toBe("DEGRADED");
    expect(result.healthy).toBe(false);
  });

  it("rejects invalid queue counts", () => {
    const tracker = new QueueStallTracker();

    const result = getQueueHealth({
      ...healthyCounts,
      waiting: -1
    }, tracker.snapshot());

    expect(result.status).toBe("DEGRADED");
    expect(result.healthy).toBe(false);
  });

  it("accumulates multiple stalled events", () => {
    const tracker = new QueueStallTracker();

    tracker.recordStalled(new Date("2026-12-30T14:00:00.000Z"));
    tracker.recordStalled(new Date("2026-12-30T14:01:00.000Z"));

    expect(tracker.snapshot().totalStalled).toBe(2);
    expect(tracker.snapshot().lastStalledAt).toBe(
      "2026-12-30T14:01:00.000Z"
    );
  });
});
