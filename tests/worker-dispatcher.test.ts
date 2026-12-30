import { describe, expect, it, vi } from "vitest";

import {
  createFssaWorkerProcessor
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
