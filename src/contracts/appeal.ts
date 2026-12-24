// src/contracts/appeal.ts

import { z } from "zod";

/**
 * BEAST 3.0
 * Appeal Coordination Contract
 *
 * Purpose:
 * - Track resident appeal requests
 * - Preserve appeal-related deadlines
 * - Record submission and review status
 * - Track supporting evidence references
 * - Maintain an auditable event history
 *
 * This contract does not determine statutory appeal
 * rights, legal sufficiency, or agency jurisdiction.
 */

const Identifier = z.string().uuid();

const Timestamp = z.string().datetime({
  offset: true
});

const NonEmptyText = z.string()
  .trim()
  .min(1)
  .max(5000);

const OptionalText = z.string()
  .trim()
  .max(5000)
  .nullable();

export const AppealProgram = z.enum([
  "SNAP",
  "MEDICAID",
  "TANF",
  "CCDF",
  "LIHEAP",
  "GENERAL_SERVICES",
  "OTHER"
]);

export type AppealProgram =
  z.infer<typeof AppealProgram>;

export const AppealType = z.enum([
  "BENEFIT_DENIAL",
  "BENEFIT_REDUCTION",
  "BENEFIT_TERMINATION",
  "PAYMENT_DISPUTE",
  "PROCESSING_DELAY",
  "ELIGIBILITY_DETERMINATION",
  "SERVICE_ACCESS",
  "OTHER"
]);

export type AppealType =
  z.infer<typeof AppealType>;

export const AppealStatus = z.enum([
  "DRAFT",
  "REQUESTED",
  "SUBMITTED",
  "ACKNOWLEDGED",
  "UNDER_REVIEW",
  "HEARING_SCHEDULED",
  "DECISION_ISSUED",
  "WITHDRAWN",
  "CLOSED"
]);

export type AppealStatus =
  z.infer<typeof AppealStatus>;

export const AppealPriority = z.enum([
  "NORMAL",
  "HIGH",
  "URGENT"
]);

export const AppealSubmissionChannel = z.enum([
  "ONLINE",
  "MAIL",
  "IN_PERSON",
  "PHONE",
  "AUTHORIZED_REPRESENTATIVE",
  "AGENCY_TRANSFER",
  "OTHER"
]);

export const AppealActorType = z.enum([
  "RESIDENT",
  "AUTHORIZED_REPRESENTATIVE",
  "CASE_WORKER",
  "AGENCY_WORKER",
  "HEARING_OFFICER",
  "OVERSIGHT",
  "SYSTEM"
]);

export const AppealOutcome = z.enum([
  "PENDING",
  "FAVORABLE",
  "PARTIALLY_FAVORABLE",
  "UNFAVORABLE",
  "DISMISSED",
  "WITHDRAWN",
  "OTHER"
]);

export const AppealEvidenceType = z.enum([
  "AGENCY_NOTICE",
  "APPLICATION_RECORD",
  "PAYMENT_RECORD",
  "IDENTITY_DOCUMENT",
  "RESIDENT_STATEMENT",
  "CORRESPONDENCE",
  "OTHER"
]);

/**
 * Reference to a document stored elsewhere.
 *
 * This contract deliberately avoids storing
 * document contents or sensitive files directly.
 */
export const AppealEvidenceReference = z.object({
  evidenceId: Identifier,
  appealId: Identifier,

  evidenceType: AppealEvidenceType,

  storageReference: NonEmptyText,

  description: z.string()
    .trim()
    .max(1000)
    .nullable(),

  submittedBy: Identifier,
  submittedAt: Timestamp,

  verified: z.boolean().default(false),
  verifiedBy: Identifier.nullable(),
  verifiedAt: Timestamp.nullable()
}).strict().superRefine((value, context) => {
  if (
    value.verified &&
    (!value.verifiedBy || !value.verifiedAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["verifiedBy"],
      message:
        "Verified evidence requires verifier identity and timestamp."
    });
  }

  if (
    !value.verified &&
    (value.verifiedBy || value.verifiedAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["verified"],
      message:
        "Unverified evidence cannot contain verification metadata."
    });
  }
});

export type AppealEvidenceReference =
  z.infer<typeof AppealEvidenceReference>;

/**
 * Main appeal record.
 */
export const AppealRecord = z.object({
  appealId: Identifier,
  residentId: Identifier,

  program: AppealProgram,
  appealType: AppealType,

  relatedCaseId: Identifier.nullable(),
  relatedDecisionId: Identifier.nullable(),

  agencyReference: z.string()
    .trim()
    .max(200)
    .nullable(),

  status: AppealStatus,
  priority: AppealPriority,

  title: NonEmptyText,
  residentStatement: NonEmptyText,

  requestedOutcome: NonEmptyText,

  submissionChannel:
    AppealSubmissionChannel.nullable(),

  submittedAt: Timestamp.nullable(),
  acknowledgedAt: Timestamp.nullable(),

  responseDueAt: Timestamp.nullable(),

  hearingAt: Timestamp.nullable(),

  decisionIssuedAt: Timestamp.nullable(),
  outcome: AppealOutcome,

  decisionSummary: OptionalText,

  assignedActorId: Identifier.nullable(),

  createdAt: Timestamp,
  updatedAt: Timestamp,

  closedAt: Timestamp.nullable(),

  version: z.number()
    .int()
    .nonnegative()
}).strict().superRefine((value, context) => {
  const created = Date.parse(value.createdAt);
  const updated = Date.parse(value.updatedAt);

  if (updated < created) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["updatedAt"],
      message:
        "Updated timestamp cannot precede creation."
    });
  }

  if (
    value.submittedAt &&
    Date.parse(value.submittedAt) < created
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["submittedAt"],
      message:
        "Submission timestamp cannot precede creation."
    });
  }

  if (
    value.acknowledgedAt &&
    (
      !value.submittedAt ||
      Date.parse(value.acknowledgedAt) <
        Date.parse(value.submittedAt)
    )
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["acknowledgedAt"],
      message:
        "Acknowledgment requires a prior submission."
    });
  }

  if (
    value.hearingAt &&
    !value.submittedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["hearingAt"],
      message:
        "A hearing cannot be scheduled before submission."
    });
  }

  if (
    value.decisionIssuedAt &&
    !value.submittedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["decisionIssuedAt"],
      message:
        "A decision cannot be recorded before submission."
    });
  }

  if (
    value.status === "DECISION_ISSUED" &&
    (
      !value.decisionIssuedAt ||
      value.outcome === "PENDING" ||
      !value.decisionSummary
    )
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["decisionSummary"],
      message:
        "Issued decisions require an outcome, timestamp, and summary."
    });
  }

  if (
    value.status === "CLOSED" &&
    !value.closedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["closedAt"],
      message:
        "Closed appeals require a closure timestamp."
    });
  }

  if (
    value.status === "WITHDRAWN" &&
    value.outcome !== "WITHDRAWN"
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["outcome"],
      message:
        "Withdrawn appeals require a withdrawn outcome."
    });
  }

  if (
    value.status !== "DECISION_ISSUED" &&
    value.decisionIssuedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message:
        "Decision timestamp requires decision-issued status."
    });
  }
});

export type AppealRecord =
  z.infer<typeof AppealRecord>;

/**
 * Resident appeal creation input.
 *
 * System-controlled fields are intentionally excluded.
 */
export const CreateAppealRequest = z.object({
  program: AppealProgram,
  appealType: AppealType,

  relatedCaseId: Identifier.optional(),
  relatedDecisionId: Identifier.optional(),

  title: NonEmptyText,
  residentStatement: NonEmptyText,
  requestedOutcome: NonEmptyText,

  submissionChannel:
    AppealSubmissionChannel.optional()
}).strict();

export type CreateAppealRequest =
  z.infer<typeof CreateAppealRequest>;

/**
 * Administrative appeal update.
 */
export const UpdateAppealRequest = z.object({
  appealId: Identifier,

  expectedVersion: z.number()
    .int()
    .nonnegative(),

  status: AppealStatus,

  priority: AppealPriority.optional(),

  assignedActorId: Identifier
    .nullable()
    .optional(),

  responseDueAt: Timestamp.nullable().optional(),

  hearingAt: Timestamp.nullable().optional(),

  outcome: AppealOutcome.optional(),

  decisionSummary: z.string()
    .trim()
    .min(1)
    .max(5000)
    .optional()
}).strict();

export type UpdateAppealRequest =
  z.infer<typeof UpdateAppealRequest>;

/**
 * Authenticated actor context.
 */
export const AppealActor = z.object({
  actorId: Identifier,
  actorType: AppealActorType,
  residentId: Identifier.nullable()
}).strict();

export type AppealActor =
  z.infer<typeof AppealActor>;

/**
 * Appeal lifecycle events.
 */
export const AppealEventType = z.enum([
  "APPEAL_CREATED",
  "APPEAL_SUBMITTED",
  "APPEAL_ACKNOWLEDGED",
  "APPEAL_ASSIGNED",
  "APPEAL_UPDATED",
  "APPEAL_EVIDENCE_ADDED",
  "APPEAL_HEARING_SCHEDULED",
  "APPEAL_DECISION_ISSUED",
  "APPEAL_WITHDRAWN",
  "APPEAL_CLOSED",
  "APPEAL_ESCALATED"
]);

export const AppealEvent = z.object({
  eventId: Identifier,
  appealId: Identifier,
  residentId: Identifier,

  eventType: AppealEventType,

  actorId: Identifier,
  actorType: AppealActorType,

  occurredAt: Timestamp,

  previousStatus: AppealStatus.nullable(),
  newStatus: AppealStatus.nullable(),

  metadata: z.record(
    z.string(),
    z.unknown()
  ).default({})
}).strict();

export type AppealEvent =
  z.infer<typeof AppealEvent>;

/**
 * Appeal action authorization.
 */
export const AppealAction = z.enum([
  "CREATE",
  "VIEW",
  "SUBMIT",
  "UPDATE",
  "ASSIGN",
  "ADD_EVIDENCE",
  "SCHEDULE_HEARING",
  "ISSUE_DECISION",
  "WITHDRAW",
  "CLOSE",
  "ESCALATE"
]);

export type AppealAction =
  z.infer<typeof AppealAction>;

export const AppealAccessInput = z.object({
  actor: AppealActor,
  action: AppealAction,
  appeal: AppealRecord
}).strict();

export type AppealAccessInput =
  z.infer<typeof AppealAccessInput>;

export const AppealAccessDecision = z.object({
  allowed: z.boolean(),

  reason: z.enum([
    "ACCESS_GRANTED",
    "RESIDENT_OWNERSHIP_CONFIRMED",
    "RESIDENT_OWNERSHIP_MISMATCH",
    "RESIDENT_ACTION_NOT_PERMITTED",
    "REPRESENTATIVE_AUTHORIZATION_REQUIRED",
    "HEARING_AUTHORITY_REQUIRED",
    "STAFF_ROLE_REQUIRED",
    "INVALID_ACCESS_CONTEXT"
  ])
}).strict();

export type AppealAccessDecision =
  z.infer<typeof AppealAccessDecision>;

/**
 * Fail-closed appeal access evaluation.
 *
 * This is an initial application-level policy.
 * Agency jurisdiction, case assignment, and
 * representative authority require additional checks.
 */
export function evaluateAppealAccess(
  input: unknown
): AppealAccessDecision {
  const parsed = AppealAccessInput.safeParse(input);

  if (!parsed.success) {
    return {
      allowed: false,
      reason: "INVALID_ACCESS_CONTEXT"
    };
  }

  const { actor, action, appeal } = parsed.data;

  const residentActions: AppealAction[] = [
    "CREATE",
    "VIEW",
    "SUBMIT",
    "ADD_EVIDENCE",
    "WITHDRAW"
  ];

  if (actor.actorType === "RESIDENT") {
    if (actor.residentId !== appeal.residentId) {
      return {
        allowed: false,
        reason: "RESIDENT_OWNERSHIP_MISMATCH"
      };
    }

    if (!residentActions.includes(action)) {
      return {
        allowed: false,
        reason: "RESIDENT_ACTION_NOT_PERMITTED"
      };
    }

    return {
      allowed: true,
      reason: "RESIDENT_OWNERSHIP_CONFIRMED"
    };
  }

  if (
    actor.actorType ===
    "AUTHORIZED_REPRESENTATIVE"
  ) {
    return {
      allowed: false,
      reason: "REPRESENTATIVE_AUTHORIZATION_REQUIRED"
    };
  }

  if (
    actor.actorType === "HEARING_OFFICER" &&
    [
      "VIEW",
      "SCHEDULE_HEARING",
      "ISSUE_DECISION"
    ].includes(action)
  ) {
    return {
      allowed: true,
      reason: "HEARING_AUTHORITY_REQUIRED"
    };
  }

  if (
    [
      "CASE_WORKER",
      "AGENCY_WORKER",
      "OVERSIGHT"
    ].includes(actor.actorType) &&
    [
      "VIEW",
      "UPDATE",
      "ASSIGN",
      "ADD_EVIDENCE",
      "ESCALATE",
      "CLOSE"
    ].includes(action)
  ) {
    return {
      allowed: true,
      reason: "ACCESS_GRANTED"
    };
  }

  return {
    allowed: false,
    reason: "STAFF_ROLE_REQUIRED"
  };
}

/**
 * Allowed appeal status transitions.
 */
export const AppealTransitions: Readonly<
  Record<AppealStatus, readonly AppealStatus[]>
> = {
  DRAFT: [
    "REQUESTED",
    "SUBMITTED",
    "WITHDRAWN"
  ],

  REQUESTED: [
    "SUBMITTED",
    "WITHDRAWN"
  ],

  SUBMITTED: [
    "ACKNOWLEDGED",
    "UNDER_REVIEW",
    "HEARING_SCHEDULED",
    "DECISION_ISSUED",
    "WITHDRAWN"
  ],

  ACKNOWLEDGED: [
    "UNDER_REVIEW",
    "HEARING_SCHEDULED",
    "DECISION_ISSUED",
    "WITHDRAWN"
  ],

  UNDER_REVIEW: [
    "HEARING_SCHEDULED",
    "DECISION_ISSUED",
    "WITHDRAWN"
  ],

  HEARING_SCHEDULED: [
    "UNDER_REVIEW",
    "DECISION_ISSUED",
    "WITHDRAWN"
  ],

  DECISION_ISSUED: [
    "CLOSED"
  ],

  WITHDRAWN: [
    "CLOSED"
  ],

  CLOSED: []
};

export function canTransitionAppeal(
  current: AppealStatus,
  next: AppealStatus
): boolean {
  return AppealTransitions[current].includes(next);
}

/**
 * Appeal deadline evaluation.
 *
 * This identifies a configured deadline that has
 * passed. It does not establish a statutory deadline.
 */
export function isAppealResponseOverdue(
  input: unknown,
  now: Date = new Date()
): boolean {
  const parsed = AppealRecord.safeParse(input);

  if (
    !parsed.success ||
    !Number.isFinite(now.getTime())
  ) {
    return false;
  }

  const appeal = parsed.data;

  if (
    !appeal.responseDueAt ||
    [
      "DECISION_ISSUED",
      "WITHDRAWN",
      "CLOSED"
    ].includes(appeal.status)
  ) {
    return false;
  }

  return Date.parse(appeal.responseDueAt) <=
    now.getTime();
}
