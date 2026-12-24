
import { z } from "zod";

/**
 * Phase 8 — Resident Event Contract
 *
 * Defines a normalized, privacy-conscious event format for resident
 * service activity across BEAST 3.0.
 *
 * This contract does not authorize an action. It describes an event
 * that has already occurred or a workflow event that needs processing.
 */

export const ResidentEventTypeSchema = z.enum([
  "RESIDENT_REGISTERED",
  "RESIDENT_PROFILE_UPDATED",
  "CONSENT_GRANTED",
  "CONSENT_REVOKED",
  "RIGHTS_NOTICE_ISSUED",
  "RIGHTS_REVIEW_REQUESTED",
  "APPEAL_CREATED",
  "APPEAL_UPDATED",
  "APPEAL_DEADLINE_APPROACHING",
  "APPEAL_RESOLVED",
  "DOCUMENT_REQUESTED",
  "DOCUMENT_RECEIVED",
  "DOCUMENT_VERIFIED",
  "DOCUMENT_REJECTED",
  "BENEFIT_APPLICATION_STARTED",
  "BENEFIT_APPLICATION_SUBMITTED",
  "BENEFIT_APPLICATION_UPDATED",
  "BENEFIT_DECISION_RECORDED",
  "BENEFIT_PAYMENT_STATUS_UPDATED",
  "CASE_ASSIGNED",
  "CASE_REASSIGNED",
  "CASE_REVIEW_REQUIRED",
  "CASE_CLOSED",
  "NOTIFICATION_PREFERENCE_UPDATED",
  "NOTIFICATION_DELIVERY_FAILED",
  "SERVICE_REFERRAL_CREATED",
  "SERVICE_REFERRAL_UPDATED",
  "SERVICE_REFERRAL_COMPLETED",
  "RESIDENT_ACTION_REQUIRED",
  "RESIDENT_ACTION_COMPLETED",
  "SERVICE_INTERRUPTION_DETECTED",
  "SERVICE_RESTORED",
  "ADMINISTRATIVE_REVIEW_STARTED",
  "ADMINISTRATIVE_REVIEW_COMPLETED",
]);

export type ResidentEventType = z.infer<
  typeof ResidentEventTypeSchema
>;

export const ResidentEventStatusSchema = z.enum([
  "recorded",
  "queued",
  "processing",
  "processed",
  "failed",
  "cancelled",
]);

export type ResidentEventStatus = z.infer<
  typeof ResidentEventStatusSchema
>;

export const ResidentEventPrioritySchema = z.enum([
  "low",
  "normal",
  "high",
  "urgent",
]);

export type ResidentEventPriority = z.infer<
  typeof ResidentEventPrioritySchema
>;

export const ResidentEventActorSchema = z.object({
  actorId: z.string().min(1).max(200),
  actorRole: z.enum([
    "resident",
    "case_worker",
    "agency_worker",
    "agency_admin",
    "oversight",
    "platform_admin",
    "system",
  ]),
  agencyId: z.string().min(1).max(200).optional(),
});

export type ResidentEventActor = z.infer<
  typeof ResidentEventActorSchema
>;

export const ResidentEventPayloadSchema = z.object({
  /**
   * Keep this payload limited to operational references and
   * non-sensitive workflow metadata.
   */
  entityType: z.string().min(1).max(100),
  entityId: z.string().min(1).max(200),

  actionRequired: z.boolean().default(false),
  actionDueAt: z.string().datetime({ offset: true }).optional(),

  referenceIds: z
    .array(z.string().min(1).max(200))
    .max(50)
    .default([]),

  metadata: z
    .record(z.string(), z.union([
      z.string().max(500),
      z.number(),
      z.boolean(),
      z.null(),
    ]))
    .default({}),
});

export type ResidentEventPayload = z.infer<
  typeof ResidentEventPayloadSchema
>;

export const ResidentEventSchema = z.object({
  eventId: z.string().min(1).max(200),

  eventType: ResidentEventTypeSchema,
  status: ResidentEventStatusSchema.default("recorded"),
  priority: ResidentEventPrioritySchema.default("normal"),

  residentId: z.string().min(1).max(200),
  caseId: z.string().min(1).max(200).optional(),

  actor: ResidentEventActorSchema,

  sourceService: z.string().min(1).max(120),

  correlationId: z.string().min(1).max(200).optional(),
  causationId: z.string().min(1).max(200).optional(),
  requestId: z.string().min(1).max(200).optional(),

  occurredAt: z.string().datetime({ offset: true }),
  recordedAt: z.string().datetime({ offset: true }),

  payload: ResidentEventPayloadSchema,

  schemaVersion: z.number().int().positive().default(1),
});

export type ResidentEvent = z.infer<
  typeof ResidentEventSchema
>;

export const CreateResidentEventSchema =
  ResidentEventSchema.omit({
    eventId: true,
    status: true,
    recordedAt: true,
    schemaVersion: true,
  }).extend({
    eventId: z.string().min(1).max(200).optional(),
    status: ResidentEventStatusSchema.optional(),
    recordedAt: z.string().datetime({ offset: true }).optional(),
    schemaVersion: z.number().int().positive().optional(),
  });

export type CreateResidentEvent = z.infer<
  typeof CreateResidentEventSchema
>;

export const UpdateResidentEventStatusSchema = z.object({
  eventId: z.string().min(1).max(200),
  status: ResidentEventStatusSchema,
  updatedAt: z.string().datetime({ offset: true }),
  reasonCode: z.string().min(1).max(100).optional(),
});

export type UpdateResidentEventStatus = z.infer<
  typeof UpdateResidentEventStatusSchema
>;

export const ResidentEventQuerySchema = z.object({
  residentId: z.string().min(1).max(200),
  caseId: z.string().min(1).max(200).optional(),
  eventTypes: z.array(ResidentEventTypeSchema).max(50).optional(),
  statuses: z.array(ResidentEventStatusSchema).max(10).optional(),
  priorities: z.array(ResidentEventPrioritySchema).max(4).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  correlationId: z.string().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).max(100000).default(0),
});

export type ResidentEventQuery = z.infer<
  typeof ResidentEventQuerySchema
>;

export const ResidentEventAccessContextSchema = z.object({
  actor: ResidentEventActorSchema,
  residentId: z.string().min(1).max(200).optional(),
  permittedAgencyIds: z.array(z.string().min(1).max(200)).default([]),
});

export type ResidentEventAccessContext = z.infer<
  typeof ResidentEventAccessContextSchema
>;

export function evaluateResidentEventAccess(
  contextInput: ResidentEventAccessContext,
  queryInput: ResidentEventQuery,
): boolean {
  const context = ResidentEventAccessContextSchema.parse(
    contextInput,
  );
  const query = ResidentEventQuerySchema.parse(queryInput);

  if (context.actor.actorRole === "resident") {
    return (
      Boolean(context.residentId) &&
      context.residentId === query.residentId
    );
  }

  if (
    context.actor.actorRole === "system" ||
    context.actor.actorRole === "platform_admin" ||
    context.actor.actorRole === "oversight"
  ) {
    return true;
  }

  if (
    context.actor.actorRole === "agency_admin" ||
    context.actor.actorRole === "agency_worker"
  ) {
    return Boolean(
      context.actor.agencyId &&
      context.permittedAgencyIds.includes(
        context.actor.agencyId,
      ),
    );
  }

  if (context.actor.actorRole === "case_worker") {
    return Boolean(
      context.residentId &&
      context.residentId === query.residentId,
    );
  }

  return false;
}

export function canTransitionResidentEventStatus(
  current: ResidentEventStatus,
  next: ResidentEventStatus,
): boolean {
  const transitions: Record<
    ResidentEventStatus,
    ResidentEventStatus[]
  > = {
    recorded: ["queued", "cancelled"],
    queued: ["processing", "cancelled", "failed"],
    processing: ["processed", "failed", "queued"],
    processed: [],
    failed: ["queued", "cancelled"],
    cancelled: [],
  };

  return transitions[current].includes(next);
}

export function isResidentEventOverdue(
  event: ResidentEvent,
  now: Date = new Date(),
): boolean {
  if (
    !event.payload.actionRequired ||
    !event.payload.actionDueAt
  ) {
    return false;
  }

  if (
    event.status === "processed" ||
    event.status === "cancelled"
  ) {
    return false;
  }

  return Date.parse(event.payload.actionDueAt) < now.getTime();
}
