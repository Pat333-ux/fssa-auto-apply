import { describe, expect, it, vi } from "vitest";

import {
  createFssaWorkerProcessor,
  getAuditIntegrityHealth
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
