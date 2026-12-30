import type {
  AuditVerificationFailureCategory,
  AuditVerificationReport
} from "./action-audit.repository.js";

export interface AuditIntegrityVerifier {
  verifyIntegrityDetailed(): Promise<AuditVerificationReport>;
}

export type AuditIntegrityMonitorStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "ERROR";

export interface AuditIntegrityMonitorResult {
  status: AuditIntegrityMonitorStatus;
  valid: boolean;
  checkedAt: string;
  durationMs: number;
  totalRecords: number;
  verifiedRecords: number;
  failedSequence?: number;
  failureCategory?:
    | AuditVerificationFailureCategory
    | "MONITOR_EXECUTION_FAILURE";
  error?: string;
}

export class AuditIntegrityMonitor {
  private readonly verifier: AuditIntegrityVerifier;

  constructor(verifier: AuditIntegrityVerifier) {
    this.verifier = verifier;
  }

  async run(): Promise<AuditIntegrityMonitorResult> {
    const startedAt = Date.now();

    try {
      const report = await this.verifier.verifyIntegrityDetailed();

      return this.fromReport(
        report,
        Math.max(0, Date.now() - startedAt)
      );
    } catch (error) {
      return {
        status: "ERROR",
        valid: false,
        checkedAt: new Date().toISOString(),
        durationMs: Math.max(0, Date.now() - startedAt),
        totalRecords: 0,
        verifiedRecords: 0,
        failureCategory: "MONITOR_EXECUTION_FAILURE",
        error: "Audit integrity verification could not be completed"
      };
    }
  }

  private fromReport(
    report: AuditVerificationReport,
    durationMs: number
  ): AuditIntegrityMonitorResult {
    return {
      status: report.valid ? "HEALTHY" : "DEGRADED",
      valid: report.valid,
      checkedAt: report.verifiedAt,
      durationMs,
      totalRecords: report.totalRecords,
      verifiedRecords: report.verifiedRecords,
      ...(report.failedSequence !== undefined
        ? { failedSequence: report.failedSequence }
        : {}),
      ...(report.failureCategory !== undefined
        ? { failureCategory: report.failureCategory }
        : {}),
      ...(report.error !== undefined
        ? { error: report.error }
        : {})
    };
  }
}
