
import { z } from "zod";

export const ContinuitySignalTypeSchema = z.enum([
  "MISSING_DOCUMENT",
  "UNANSWERED_NOTICE",
  "UPCOMING_RECERTIFICATION",
  "PAYMENT_DELAY",
  "CASEWORKER_UNASSIGNED",
  "PENDING_VERIFICATION",
  "SYSTEM_PROCESSING_DELAY",
  "SERVICE_REFERRAL_UNCONFIRMED",
  "RESIDENT_CONTACT_UNSUCCESSFUL",
  "APPEAL_DEADLINE_APPROACHING",
  "DATA_INTEGRATION_FAILURE",
]);

export const ContinuitySeveritySchema = z.enum([
  "LOW",
  "MODERATE",
  "HIGH",
  "CRITICAL",
]);

export const ContinuitySignalSchema = z.object({
  signalId: z.string().trim().min(1).max(128),
  residentId: z.string().trim().min(1).max(128),
  caseId: z.string().trim().min(1).max(128).nullable().default(null),
  signalType: ContinuitySignalTypeSchema,
  description: z.string().trim().min(1).max(2000),
  detectedAt: z.string().datetime({ offset: true }),
  dueAt: z.string().datetime({ offset: true }).nullable().default(null),
  sourceSystem: z.string().trim().min(1).max(100),
  sourceReference: z.string().trim().max(256).nullable().default(null),
  resolved: z.boolean().default(false),
});

export const ContinuityAssessmentRequestSchema = z.object({
  residentId: z.string().trim().min(1).max(128),
  assessedAt: z.string().datetime({ offset: true }),
  signals: z.array(ContinuitySignalSchema).max(200),
  lookAheadDays: z.number().int().min(0).max(365).default(30),
});

export const ContinuityRiskFindingSchema = z.object({
  signalId: z.string(),
  signalType: ContinuitySignalTypeSchema,
  severity: ContinuitySeveritySchema,
  explanation: z.string(),
  recommendedAction: z.string(),
  dueAt: z.string().nullable(),
  sourceSystem: z.string(),
  sourceReference: z.string().nullable(),
});

export const ContinuityAssessmentSchema = z.object({
  assessmentId: z.string().min(1),
  residentId: z.string().min(1),
  assessedAt: z.string().datetime({ offset: true }),
  overallSeverity: ContinuitySeveritySchema,
  findings: z.array(ContinuityRiskFindingSchema),
  unresolvedSignalCount: z.number().int().nonnegative(),
  criticalFindingCount: z.number().int().nonnegative(),
  requiresHumanReview: z.boolean(),
  assessmentVersion: z.literal("1.0.0"),
});

export type ContinuitySignal = z.infer<
  typeof ContinuitySignalSchema
>;

export type ContinuityAssessmentRequest = z.infer<
  typeof ContinuityAssessmentRequestSchema
>;

export type ContinuityAssessment = z.infer<
  typeof ContinuityAssessmentSchema
>;

export interface ContinuityAssessmentAudit {
  record(input: {
    assessmentId: string;
    residentId: string;
    overallSeverity: z.infer<
      typeof ContinuitySeveritySchema
    >;
    assessedAt: string;
    findingCount: number;
  }): Promise<void>;
}

export interface ContinuityRiskDependencies {
  audit?: ContinuityAssessmentAudit;
  createAssessmentId?: () => string;
}

const SEVERITY_WEIGHT: Record<
  z.infer<typeof ContinuitySeveritySchema>,
  number
> = {
  LOW: 1,
  MODERATE: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const SIGNAL_SEVERITY: Record<
  z.infer<typeof ContinuitySignalTypeSchema>,
  z.infer<typeof ContinuitySeveritySchema>
> = {
  MISSING_DOCUMENT: "MODERATE",
  UNANSWERED_NOTICE: "MODERATE",
  UPCOMING_RECERTIFICATION: "MODERATE",
  PAYMENT_DELAY: "HIGH",
  CASEWORKER_UNASSIGNED: "MODERATE",
  PENDING_VERIFICATION: "MODERATE",
  SYSTEM_PROCESSING_DELAY: "HIGH",
  SERVICE_REFERRAL_UNCONFIRMED: "MODERATE",
  RESIDENT_CONTACT_UNSUCCESSFUL: "LOW",
  APPEAL_DEADLINE_APPROACHING: "HIGH",
  DATA_INTEGRATION_FAILURE: "HIGH",
};

const RECOMMENDED_ACTION: Record<
  z.infer<typeof ContinuitySignalTypeSchema>,
  string
> = {
  MISSING_DOCUMENT:
    "Review the document request and provide accessible instructions for submitting the missing item.",
  UNANSWERED_NOTICE:
    "Confirm that the notice was delivered and provide a clear way for the resident to respond.",
  UPCOMING_RECERTIFICATION:
    "Notify the resident of the recertification process and applicable deadline.",
  PAYMENT_DELAY:
    "Route the payment issue for prompt human review and verify the payment status.",
  CASEWORKER_UNASSIGNED:
    "Route the case for assignment to an authorized worker.",
  PENDING_VERIFICATION:
    "Check the verification workflow and identify any outstanding action.",
  SYSTEM_PROCESSING_DELAY:
    "Investigate the processing delay and provide a status update.",
  SERVICE_REFERRAL_UNCONFIRMED:
    "Confirm whether the referral was received and whether the resident connected with the service.",
  RESIDENT_CONTACT_UNSUCCESSFUL:
    "Review contact methods and consider accessible alternatives.",
  APPEAL_DEADLINE_APPROACHING:
    "Route the appeal for prompt review and communicate verified deadline information.",
  DATA_INTEGRATION_FAILURE:
    "Investigate the integration failure and verify whether the resident's case data remains current.",
};

function isWithinLookAhead(
  dueAt: string | null,
  assessedAt: Date,
  lookAheadDays: number,
): boolean {
  if (!dueAt) return false;

  const due = new Date(dueAt);
  const end = new Date(assessedAt);
  end.setUTCDate(end.getUTCDate() + lookAheadDays);

  return due.getTime() >= assessedAt.getTime() &&
    due.getTime() <= end.getTime();
}

function severityForSignal(
  signal: ContinuitySignal,
  assessedAt: Date,
  lookAheadDays: number,
): z.infer<typeof ContinuitySeveritySchema> {
  let severity = SIGNAL_SEVERITY[signal.signalType];

  if (
    signal.dueAt &&
    new Date(signal.dueAt).getTime() < assessedAt.getTime()
  ) {
    severity = "HIGH";
  } else if (
    isWithinLookAhead(signal.dueAt, assessedAt, lookAheadDays)
  ) {
    severity =
      SEVERITY_WEIGHT[severity] >= SEVERITY_WEIGHT.HIGH
        ? "CRITICAL"
        : "HIGH";
  }

  return severity;
}

function overallSeverity(
  findings: Array<z.infer<typeof ContinuityRiskFindingSchema>>,
): z.infer<typeof ContinuitySeveritySchema> {
  if (findings.length === 0) return "LOW";

  return findings.reduce((highest, finding) => {
    return SEVERITY_WEIGHT[finding.severity] >
      SEVERITY_WEIGHT[highest]
      ? finding.severity
      : highest;
  }, "LOW" as z.infer<typeof ContinuitySeveritySchema>);
}

export class ContinuityRiskService {
  private readonly audit?: ContinuityAssessmentAudit;
  private readonly createAssessmentId: () => string;

  constructor(dependencies: ContinuityRiskDependencies = {}) {
    this.audit = dependencies.audit;
    this.createAssessmentId =
      dependencies.createAssessmentId ??
      (() => crypto.randomUUID());
  }

  async assess(
    rawRequest: ContinuityAssessmentRequest,
  ): Promise<ContinuityAssessment> {
    const request =
      ContinuityAssessmentRequestSchema.parse(rawRequest);

    const assessedAt = new Date(request.assessedAt);

    const relevantSignals = request.signals.filter(
      (signal) =>
        signal.residentId === request.residentId &&
        !signal.resolved,
    );

    const findings = relevantSignals.map((signal) => {
      const severity = severityForSignal(
        signal,
        assessedAt,
        request.lookAheadDays,
      );

      return {
        signalId: signal.signalId,
        signalType: signal.signalType,
        severity,
        explanation: signal.description,
        recommendedAction: RECOMMENDED_ACTION[signal.signalType],
        dueAt: signal.dueAt,
        sourceSystem: signal.sourceSystem,
        sourceReference: signal.sourceReference,
      };
    });

    const criticalFindingCount = findings.filter(
      (finding) => finding.severity === "CRITICAL",
    ).length;

    const severity = overallSeverity(findings);

    const assessment = ContinuityAssessmentSchema.parse({
      assessmentId: this.createAssessmentId(),
      residentId: request.residentId,
      assessedAt: request.assessedAt,
      overallSeverity: severity,
      findings,
      unresolvedSignalCount: relevantSignals.length,
      criticalFindingCount,
      requiresHumanReview:
        severity === "HIGH" || severity === "CRITICAL",
      assessmentVersion: "1.0.0",
    });

    if (this.audit) {
      await this.audit.record({
        assessmentId: assessment.assessmentId,
        residentId: assessment.residentId,
        overallSeverity: assessment.overallSeverity,
        assessedAt: assessment.assessedAt,
        findingCount: assessment.findings.length,
      });
    }

    return assessment;
  }
}
