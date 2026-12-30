import { describe, expect, it, vi } from "vitest";

import {
  ActionAuditService
} from "../../../src/intelligence/action-engine/persistence/action-audit.service";

import type {
  ActionAuditRepository
} from "../../../src/intelligence/action-engine/persistence/action-audit.repository";

const validReport = {
  valid: true,
  totalRecords: 3,
  verifiedRecords: 3,
  verifiedAt: "2026-12-30T14:00:00.000Z"
};

function createService(
  overrides: Record<string, unknown> = {},
  allowAuditReads = true
) {
  const repository = {
    verifyChain: vi.fn().mockResolvedValue({
      valid: true,
      verifiedRecords: 3
    }),
    verifyChainDetailed: vi.fn().mockResolvedValue(validReport),
    ...overrides
  };

  return {
    repository,
    service: new ActionAuditService(
      repository as unknown as ActionAuditRepository,
      { allowAuditReads }
    )
  };
}

describe("ActionAuditService.verifyIntegrityDetailed", () => {
  it("returns the complete structured verification report", async () => {
    const { repository, service } = createService();

    const report = await service.verifyIntegrityDetailed();

    expect(report).toEqual(validReport);
    expect(repository.verifyChainDetailed).toHaveBeenCalledTimes(1);
  });

  it("returns a failed integrity report without hiding diagnostics", async () => {
    const failedReport = {
      valid: false,
      totalRecords: 5,
      verifiedRecords: 2,
      failedSequence: 3,
      failureCategory: "HMAC_INTEGRITY_FAILURE" as const,
      error: "Audit event hash verification failed",
      verifiedAt: "2026-12-30T14:00:00.000Z"
    };

    const { service } = createService({
      verifyChainDetailed: vi.fn().mockResolvedValue(failedReport)
    });

    await expect(service.verifyIntegrityDetailed())
      .resolves.toEqual(failedReport);
  });

  it("rejects verification when audit reads are disabled", async () => {
    const { repository, service } = createService({}, false);

    await expect(service.verifyIntegrityDetailed())
      .rejects.toThrow();

    expect(repository.verifyChainDetailed).not.toHaveBeenCalled();
  });

  it("preserves the existing verifyIntegrity contract", async () => {
    const { repository, service } = createService();

    await expect(service.verifyIntegrity()).resolves.toEqual({
      valid: true,
      verifiedRecords: 3
    });

    expect(repository.verifyChain).toHaveBeenCalledTimes(1);
    expect(repository.verifyChainDetailed).not.toHaveBeenCalled();
  });
});
