// src/contracts/resident-rights.ts

import { z } from "zod";

/**
 * BEAST 3.0
 * Resident Rights & Administrative Protection
 * Contract Version 1.0
 */

export const ResidentRightType = z.enum([
  "ACCESS_INFORMATION",
  "RECEIVE_NOTICE",
  "RECEIVE_EXPLANATION",
  "REQUEST_CORRECTION",
  "REQUEST_ADMINISTRATIVE_REVIEW",
  "REQUEST_APPEAL",
  "REQUEST_LANGUAGE_ASSISTANCE",
  "REQUEST_ACCESSIBILITY_ASSISTANCE",
  "REPORT_PRIVACY_CONCERN",
  "REQUEST_HUMAN_ASSISTANCE"
]);

export type ResidentRightType =
  z.infer<typeof ResidentRightType>;

export const ResidentRightStatus = z.enum([
  "OPEN",
  "ACKNOWLEDGED",
  "IN_REVIEW",
  "ACTION_REQUIRED",
  "RESOLVED",
  "CLOSED"
]);

export type ResidentRightStatus =
  z.infer<typeof ResidentRightStatus>;

export const ResidentRightPriority = z.enum([
  "LOW",
  "NORMAL",
  "HIGH",
  "URGENT"
]);

export const ResidentRightActorType = z.enum([
  "RESIDENT",
  "AUTHORIZED_REPRESENTATIVE",
  "CASE_WORKER",
  "AGENCY_WORKER",
  "OVERSIGHT",
  "SYSTEM"
]);

export const ResidentRightCategory = z.enum([
  "BENEFITS",
  "PRIVACY",
  "DATA_ACCURACY",
  "ACCESSIBILITY",
  "ADMINISTRATIVE_PROCESS",
  "SERVICE_CONTINUITY",
  "OTHER"
]);

const Identifier = z.string().uuid();

const Timestamp = z.string().datetime({
  offset: true
});

const Description = z.string()
  .trim()
  .min(1)
  .max(5000);

/**
 * A single resident-rights request.
 */
export const ResidentRightRequest = z.object({
  requestId: Identifier,
  residentId: Identifier,

  rightType: ResidentRightType,
  category: ResidentRightCategory,

  status: ResidentRightStatus,
  priority: ResidentRightPriority,

  description: Description,

  relatedCaseId: Identifier.nullable(),
  relatedDecisionId: Identifier.nullable(),

  assignedActorId: Identifier.nullable(),

  createdAt: Timestamp,
  updatedAt: Timestamp,

  dueAt: Timestamp.nullable(),
  resolvedAt: Timestamp.nullable(),

  resolutionSummary: z.string()
    .trim()
    .min(1)
    .max(5000)
    .nullable(),

  version: z.number().int().nonnegative()
}).strict().superRefine((value, context) => {
  const created = Date.parse(value.createdAt);
  const updated = Date.parse(value.updatedAt);

  if (updated < created) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["updatedAt"],
      message: "Updated time cannot precede creation."
    });
  }

  if (
    value.dueAt &&
    Date.parse(value.dueAt) < created
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dueAt"],
      message: "Due time cannot precede creation."
    });
  }

  if (
    value.resolvedAt &&
    (
      Date.parse(value.resolvedAt) < created ||
      Date.parse(value.resolvedAt) > updated
    )
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resolvedAt"],
      message: "Resolution time is inconsistent."
    });
  }

  if (
    value.status === "RESOLVED" &&
    (!value.resolvedAt || !value.resolutionSummary)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resolutionSummary"],
      message: "Resolved requests require a resolution and timestamp."
    });
  }

  if (
    !["RESOLVED", "CLOSED"].includes(value.status) &&
    (value.resolvedAt || value.resolutionSummary)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message: "Unresolved requests cannot contain a final resolution."
    });
  }

  if (
    value.status === "CLOSED" &&
    (!value.resolvedAt || !value.resolutionSummary)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["status"],
      message: "Closure requires a documented resolution."
    });
  }
});

export type ResidentRightRequest =
  z.infer<typeof ResidentRightRequest>;

/**
 * Resident-facing request submission.
 *
 * Status, priority, timestamps and assignment
 * must be established by the server.
 */
export const CreateResidentRightRequest = z.object({
  rightType: ResidentRightType,
  category: ResidentRightCategory,
  description: Description,

  relatedCaseId: Identifier.optional(),
  relatedDecisionId: Identifier.optional()
}).strict();

export type CreateResidentRightRequest =
  z.infer<typeof CreateResidentRightRequest>;

/**
 * Administrative update command.
 */
export const UpdateResidentRightRequest = z.object({
  requestId: Identifier,

  expectedVersion: z.number()
    .int()
    .nonnegative(),

  status: ResidentRightStatus,

  assignedActorId: Identifier
    .nullable()
    .optional(),

  resolutionSummary: z.string()
    .trim()
    .min(1)
    .max(5000)
    .optional()
}).strict();

export type UpdateResidentRightRequest =
  z.infer<typeof UpdateResidentRightRequest>;

/**
 * Trusted actor context.
 *
 * Construct from authenticated server-side
 * identity, never directly from request body.
 */
export const ResidentRightActor = z.object({
  actorId: Identifier,
  actorType: ResidentRightActorType,
  residentId: Identifier.nullable()
}).strict();

export type ResidentRightActor =
  z.infer<typeof ResidentRightActor>;

/**
 * Immutable administrative event contract.
 */
export const ResidentRightEventType = z.enum([
  "RIGHT_REQUEST_CREATED",
  "RIGHT_REQUEST_ACKNOWLEDGED",
  "RIGHT_REQUEST_ASSIGNED",
  "RIGHT_REQUEST_UPDATED",
  "RIGHT_REQUEST_RESOLVED",
  "RIGHT_REQUEST_CLOSED",
  "RIGHT_REQUEST_REOPENED",
  "RIGHT_REQUEST_ESCALATED"
]);

export const ResidentRightEvent = z.object({
  eventId: Identifier,
  requestId: Identifier,
  residentId: Identifier,

  eventType: ResidentRightEventType,

  actorId: Identifier,
  actorType: ResidentRightActorType,

  occurredAt: Timestamp,

  previousStatus:
    ResidentRightStatus.nullable(),

  newStatus:
    ResidentRightStatus.nullable(),

  metadata: z.record(
    z.string(),
    z.unknown()
  ).default({})
}).strict();

export type ResidentRightEvent =
  z.infer<typeof ResidentRightEvent>;

/**
 * Administrative action permission contract.
 */
export const ResidentRightAction = z.enum([
  "SUBMIT",
  "VIEW",
  "ACKNOWLEDGE",
  "ASSIGN",
  "UPDATE",
  "RESOLVE",
  "CLOSE",
  "REOPEN",
  "ESCALATE"
]);

export type ResidentRightAction =
  z.infer<typeof ResidentRightAction>;

export const ResidentRightAccessInput = z.object({
  actor: ResidentRightActor,
  action: ResidentRightAction,
  request: ResidentRightRequest
}).strict();

export type ResidentRightAccessInput =
  z.infer<typeof ResidentRightAccessInput>;

export const ResidentRightAccessDecision = z.object({
  allowed: z.boolean(),

  reason: z.enum([
    "ACCESS_GRANTED",
    "RESIDENT_OWNERSHIP_CONFIRMED",
    "RESIDENT_OWNERSHIP_MISMATCH",
    "RESIDENT_ACTION_NOT_PERMITTED",
    "REPRESENTATIVE_AUTHORIZATION_REQUIRED",
    "STAFF_ROLE_REQUIRED",
    "INVALID_ACCESS_CONTEXT"
  ])
}).strict();

export type ResidentRightAccessDecision =
  z.infer<typeof ResidentRightAccessDecision>;

/**
 * Fail-closed role and resident ownership policy.
 *
 * Representative authorization is intentionally
 * not assumed by this contract.
 */
export function evaluateResidentRightAccess(
  input: unknown
): ResidentRightAccessDecision {
  const parsed =
    ResidentRightAccessInput.safeParse(input);

  if (!parsed.success) {
    return {
      allowed: false,
      reason: "INVALID_ACCESS_CONTEXT"
    };
  }

  const { actor, action, request } = parsed.data;

  const residentActions: ResidentRightAction[] = [
    "SUBMIT",
    "VIEW"
  ];

  const staffActions: ResidentRightAction[] = [
    "VIEW",
    "ACKNOWLEDGE",
    "ASSIGN",
    "UPDATE",
    "RESOLVE",
    "CLOSE",
    "REOPEN",
    "ESCALATE"
  ];

  if (actor.actorType === "RESIDENT") {
    if (
      actor.residentId !== request.residentId
    ) {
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
    [
      "CASE_WORKER",
      "AGENCY_WORKER",
      "OVERSIGHT"
    ].includes(actor.actorType) &&
    staffActions.includes(action)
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
 * Permitted administrative state transitions.
 */
export const ResidentRightTransitions: Readonly<
  Record<
    ResidentRightStatus,
    readonly ResidentRightStatus[]
  >
> = {
  OPEN: [
    "ACKNOWLEDGED",
    "IN_REVIEW",
    "ACTION_REQUIRED",
    "RESOLVED"
  ],

  ACKNOWLEDGED: [
    "IN_REVIEW",
    "ACTION_REQUIRED",
    "RESOLVED"
  ],

  IN_REVIEW: [
    "ACTION_REQUIRED",
    "RESOLVED"
  ],

  ACTION_REQUIRED: [
    "IN_REVIEW",
    "RESOLVED"
  ],

  RESOLVED: [
    "CLOSED",
    "IN_REVIEW"
  ],

  CLOSED: [
    "IN_REVIEW"
  ]
};

/**
 * Validate a proposed status transition.
 */
export function canTransitionResidentRight(
  current: ResidentRightStatus,
  next: ResidentRightStatus
): boolean {
  return ResidentRightTransitions[current]
    .includes(next);
}

/**
 * Validate an administrative update against
 * the existing request and optimistic version.
 */
export function validateResidentRightUpdate(
  current: unknown,
  command: unknown
):
  | {
      valid: true;
      request: ResidentRightRequest;
      command: UpdateResidentRightRequest;
    }
  | {
      valid: false;
      reason:
        | "INVALID_REQUEST"
        | "INVALID_COMMAND"
        | "REQUEST_MISMATCH"
        | "VERSION_CONFLICT"
        | "INVALID_TRANSITION"
        | "RESOLUTION_REQUIRED";
    } {
  const existing =
    ResidentRightRequest.safeParse(current);

  if (!existing.success) {
    return {
      valid: false,
      reason: "INVALID_REQUEST"
    };
  }

  const update =
    UpdateResidentRightRequest.safeParse(
      command
    );

  if (!update.success) {
    return {
      valid: false,
      reason: "INVALID_COMMAND"
    };
  }

  const request = existing.data;
  const next = update.data;

  if (request.requestId !== next.requestId) {
    return {
      valid: false,
      reason: "REQUEST_MISMATCH"
    };
  }

  if (request.version !== next.expectedVersion) {
    return {
      valid: false,
      reason: "VERSION_CONFLICT"
    };
  }

  if (
    !canTransitionResidentRight(
      request.status,
      next.status
    )
  ) {
    return {
      valid: false,
      reason: "INVALID_TRANSITION"
    };
  }

  if (
    next.status === "RESOLVED" &&
    !next.resolutionSummary
  ) {
    return {
      valid: false,
      reason: "RESOLUTION_REQUIRED"
    };
  }

  return {
    valid: true,
    request,
    command: next
  };
}

/**
 * Resident-facing status explanation.
 *
 * No automated explanation should be treated
 * as an official agency determination.
 */
export const ResidentRightStatusMessages:
  Readonly<Record<ResidentRightStatus, string>> = {
    OPEN:
      "Your request has been recorded and is awaiting review.",

    ACKNOWLEDGED:
      "Your request has been acknowledged.",

    IN_REVIEW:
      "Your request is currently under administrative review.",

    ACTION_REQUIRED:
      "Additional action may be needed to continue processing your request.",

    RESOLVED:
      "A resolution has been recorded for your request.",

    CLOSED:
      "Your request has been administratively closed. You may seek further assistance or review where applicable."
  };

/**
 * Determine whether an unresolved request has
 * exceeded its configured administrative deadline.
 */
export function isResidentRightOverdue(
  input: unknown,
  now: Date = new Date()
): boolean {
  const parsed =
    ResidentRightRequest.safeParse(input);

  if (
    !parsed.success ||
    !Number.isFinite(now.getTime())
  ) {
    return false;
  }

  const request = parsed.data;

  if (
    !request.dueAt ||
    ["RESOLVED", "CLOSED"].includes(
      request.status
    )
  ) {
    return false;
  }

  return Date.parse(request.dueAt) <=
    now.getTime();
}
