
import { z } from "zod";

/**
 * BEAST 3.0
 * Unified Resident Case Management
 *
 * Phase 9 — Resident Case Management & Service Coordination
 *
 * This contract defines the shared resident case structure.
 * It does not make eligibility or benefits determinations.
 */

export const ResidentCaseStatusSchema = z.enum([
  "intake",
  "open",
  "assessment",
  "service_planning",
  "active",
  "pending_resident",
  "pending_agency",
  "under_review",
  "suspended",
  "closed",
  "reopened",
]);

export const ResidentCasePrioritySchema = z.enum([
  "low",
  "normal",
  "high",
  "urgent",
]);

export const ResidentCaseTypeSchema = z.enum([
  "general_assistance",
  "food_assistance",
  "housing_stability",
  "family_stability",
  "employment",
  "healthcare_navigation",
  "behavioral_health_navigation",
  "disability_support",
  "financial_stability",
  "multi_service",
  "other",
]);

export const ResidentCaseActorRoleSchema = z.enum([
  "resident",
  "case_worker",
  "agency_worker",
  "agency_admin",
  "oversight",
  "platform_admin",
  "system",
]);

export const ResidentCaseActorSchema = z.object({
  actorId: z.string().min(1).max(128),
  role: ResidentCaseActorRoleSchema,
  agencyId: z.string().min(1).max(128).optional(),
});

export const ResidentCaseSchema = z.object({
  caseId: z.string().min(1).max(128),

  residentId: z.string().min(1).max(128),

  caseNumber: z.string().min(1).max(64),

  caseType: ResidentCaseTypeSchema,

  status: ResidentCaseStatusSchema.default("intake"),

  priority: ResidentCasePrioritySchema.default("normal"),

  assignedWorkerId: z.string().min(1).max(128).nullable().default(null),

  assignedAgencyId: z.string().min(1).max(128).nullable().default(null),

  summary: z.string().max(2000).optional(),

  openedAt: z.coerce.date().optional(),

  lastActivityAt: z.coerce.date().optional(),

  closedAt: z.coerce.date().nullable().optional(),

  version: z.number().int().positive().default(1),

  createdAt: z.coerce.date().optional(),

  updatedAt: z.coerce.date().optional(),
}).strict().superRefine((record, context) => {
  if (
    record.status === "closed" &&
    record.closedAt === undefined
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["closedAt"],
      message: "A closed case must include a closure timestamp.",
    });
  }

  if (
    record.status !== "closed" &&
    record.closedAt != null
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["closedAt"],
      message: "Only closed cases may have a closure timestamp.",
    });
  }
});

export const CreateResidentCaseSchema = z.object({
  residentId: z.string().min(1).max(128),
  caseNumber: z.string().min(1).max(64),
  caseType: ResidentCaseTypeSchema,
  priority: ResidentCasePrioritySchema.default("normal"),
  summary: z.string().max(2000).optional(),
}).strict();

export const UpdateResidentCaseSchema = z.object({
  caseType: ResidentCaseTypeSchema.optional(),
  priority: ResidentCasePrioritySchema.optional(),
  summary: z.string().max(2000).optional(),
  assignedWorkerId: z.string().min(1).max(128).nullable().optional(),
  assignedAgencyId: z.string().min(1).max(128).nullable().optional(),
  expectedVersion: z.number().int().positive(),
}).strict();

export const ResidentCaseQuerySchema = z.object({
  residentId: z.string().min(1).max(128).optional(),
  assignedWorkerId: z.string().min(1).max(128).optional(),
  assignedAgencyId: z.string().min(1).max(128).optional(),
  status: ResidentCaseStatusSchema.optional(),
  priority: ResidentCasePrioritySchema.optional(),
  caseType: ResidentCaseTypeSchema.optional(),
  limit: z.number().int().min(1).max(100).default(25),
  cursor: z.string().optional(),
}).strict();

export const ResidentCaseAccessContextSchema = z.object({
  actor: ResidentCaseActorSchema,
  residentId: z.string().min(1).max(128).optional(),
  caseId: z.string().min(1).max(128).optional(),
  assignedCaseIds: z.array(z.string().min(1).max(128)).optional(),
  authorizedAgencyIds: z.array(z.string().min(1).max(128)).optional(),
}).strict();

export type ResidentCaseStatus = z.infer<
  typeof ResidentCaseStatusSchema
>;

export type ResidentCasePriority = z.infer<
  typeof ResidentCasePrioritySchema
>;

export type ResidentCaseType = z.infer<
  typeof ResidentCaseTypeSchema
>;

export type ResidentCaseActor = z.infer<
  typeof ResidentCaseActorSchema
>;

export type ResidentCase = z.infer<
  typeof ResidentCaseSchema
>;

export type CreateResidentCase = z.infer<
  typeof CreateResidentCaseSchema
>;

export type UpdateResidentCase = z.infer<
  typeof UpdateResidentCaseSchema
>;

export type ResidentCaseQuery = z.infer<
  typeof ResidentCaseQuerySchema
>;

export type ResidentCaseAccessContext = z.infer<
  typeof ResidentCaseAccessContextSchema
>;

/**
 * Evaluates whether an authenticated actor may access a case.
 *
 * IMPORTANT:
 * The supplied context must be constructed by trusted server-side
 * authentication and authorization middleware.
 *
 * This helper is not a replacement for database-level access controls.
 */
export function evaluateResidentCaseAccess(
  caseRecord: Pick<
    ResidentCase,
    "caseId" | "residentId" | "assignedWorkerId" | "assignedAgencyId"
  >,
  context: ResidentCaseAccessContext,
): boolean {
  const { actor } = context;

  switch (actor.role) {
    case "resident":
      return (
        actor.actorId === caseRecord.residentId &&
        (context.residentId === undefined ||
          context.residentId === caseRecord.residentId)
      );

    case "case_worker":
      return (
        context.assignedCaseIds?.includes(caseRecord.caseId) === true ||
        (
          caseRecord.assignedWorkerId === actor.actorId &&
          caseRecord.assignedWorkerId !== null
        )
      );

    case "agency_worker":
    case "agency_admin":
      return (
        actor.agencyId !== undefined &&
        caseRecord.assignedAgencyId === actor.agencyId &&
        (
          context.authorizedAgencyIds === undefined ||
          context.authorizedAgencyIds.includes(actor.agencyId)
        )
      );

    case "oversight":
    case "platform_admin":
      return true;

    case "system":
      return false;

    default:
      return false;
  }
}

/**
 * Validates whether a case status transition is structurally allowed.
 * Actual transitions must also be authorized by the lifecycle service.
 */
export function canTransitionResidentCaseStatus(
  current: ResidentCaseStatus,
  next: ResidentCaseStatus,
): boolean {
  const transitions: Record<
    ResidentCaseStatus,
    ResidentCaseStatus[]
  > = {
    intake: ["open", "assessment", "closed"],
    open: ["assessment", "service_planning", "closed"],
    assessment: ["service_planning", "active", "pending_resident", "closed"],
    service_planning: ["active", "pending_resident", "closed"],
    active: ["pending_resident", "pending_agency", "under_review", "suspended", "closed"],
    pending_resident: ["active", "under_review", "closed"],
    pending_agency: ["active", "under_review", "closed"],
    under_review: ["active", "pending_resident", "pending_agency", "closed"],
    suspended: ["active", "under_review", "closed"],
    closed: ["reopened"],
    reopened: ["assessment", "service_planning", "active", "closed"],
  };

  return transitions[current].includes(next);
}
