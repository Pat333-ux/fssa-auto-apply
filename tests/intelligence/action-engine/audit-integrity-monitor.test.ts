import { describe, expect, it, vi } from "vitest";

import {
  AuditIntegrityMonitor
} from "../../../src/intelligence/action-engine/persistence/audit-integrity-monitor";

import type {
  AuditIntegrityVerifier
} from "../../../src/intelligence/action-engine/persistence/audit-integrity-monitor";

const verifiedAt = "2026-12-30T14:00:00.000Z";

function createVerifier(
  overrides: Record<string, unknown> = {}
) {
  return {
    verifyIntegrityDetailed: vi.fn().mockResolvedValue({
      valid: true,
      totalRecords: 3,
      verifiedRecords: 3,
      verifiedAt
    }),
    ...overrides
  };
}

describe("AuditIntegrityMonitor", () => {
  it("reports healthy verification with record counts", async () => {
    const verifier = createVerifier();
    const monitor = new AuditIntegrityMonitor(
      verifier as unknown as AuditIntegrityVerifier
    );

    const result = await monitor.run();

    expect(result).toMatchObject({
      status: "HEALTHY",
      valid: true,
      checkedAt: verifiedAt,
      totalRecords: 3,
      verifiedRecords: 3
    });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(verifier.verifyIntegrityDetailed).toHaveBeenCalledTimes(1);
  });

  it("reports degraded status and preserves integrity diagnostics", async () => {
    const verifier = createVerifier({
      verifyIntegrityDetailed: vi.fn().mockResolvedValue({
        valid: false,
        totalRecords: 5,
        verifiedRecords: 2,
        failedSequence: 3,
        failureCategory: "HMAC_INTEGRITY_FAILURE",
        error: "Audit event hash verification failed",
        verifiedAt
      })
    });

    const monitor = new AuditIntegrityMonitor(
      verifier as unknown as AuditIntegrityVerifier
    );

    await expect(monitor.run()).resolves.toMatchObject({
      status: "DEGRADED",
      valid: false,
      totalRecords: 5,
      verifiedRecords: 2,
      failedSequence: 3,
      failureCategory: "HMAC_INTEGRITY_FAILURE",
      error: "Audit event hash verification failed"
    });
  });

  it("returns a safe error when verification throws", async () => {
    const verifier = createVerifier({
      verifyIntegrityDetailed: vi.fn().mockRejectedValue(
        new Error("Sensitive database connection details")
      )
    });

    const monitor = new AuditIntegrityMonitor(
      verifier as unknown as AuditIntegrityVerifier
    );

    const result = await monitor.run();

    expect(result).toMatchObject({
      status: "ERROR",
      valid: false,
      totalRecords: 0,
      verifiedRecords: 0,
      failureCategory: "MONITOR_EXECUTION_FAILURE",
      error: "Audit integrity verification could not be completed"
    });
    expect(result.error).not.toContain("Sensitive database");
  });

  it("handles non-Error thrown values safely", async () => {
    const verifier = createVerifier({
      verifyIntegrityDetailed: vi.fn().mockRejectedValue("unexpected failure")
    });

    const monitor = new AuditIntegrityMonitor(
      verifier as unknown as AuditIntegrityVerifier
    );

    await expect(monitor.run()).resolves.toMatchObject({
      status: "ERROR",
      failureCategory: "MONITOR_EXECUTION_FAILURE",
      error: "Audit integrity verification could not be completed"
    });
  });
});
