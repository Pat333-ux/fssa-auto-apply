
import { randomUUID } from "node:crypto";
import { z } from "zod";

/**
 * Phase 8 — Audit Correlator
 *
 * Provides a consistent, read-oriented audit timeline across BEAST services.
 *
 * Important:
 * - Correlation uses explicit identifiers only.
 * - Source audit records are never modified.
 * - Sensitive event details are not returned by default.
 * - Repository implementations must enforce durable uniqueness.
 * - Production adapters should use a shared audit store or transactional outbox.
 */

export const AuditSensitivitySchema = z.enum([
  "public",
  "internal",
  "confidential",
  "restricted",
]);

export const AuditOutcomeSchema = z.enum([
  "success",
  "failure",
  "pending",
  "blocked",
  "unknown",
]);

export const AuditEventSchema = z.object({
  eventId: z.string().min(1).max(200),
  eventType: z.string().min(1).max(160),
  occurredAt: z.string().datetime({ offset: true }),
  sourceService: z.string().min(1).max(120),

  actorId: z.string().min(1).max(200),
  actorRole: z.string().min(1).max(80),

  residentId: z.string().min(1).max(200).optional(),
  caseId: z.string().min(1).max(200).optional(),

  correlationId: z.string().min(1).max(200).optional(),
  causationId: z.string().min(1).max(200).optional(),
  requestId: z.string().min(1).max(200).optional(),
  traceId: z.string().min(1).max(200).optional(),

  entityType: z.string().min(1).max(100).optional(),
  entityId: z.string().min(1).max(200).optional(),

  version: z.number().int().nonnegative().optional(),
  outcome: AuditOutcomeSchema.default("unknown"),
  sensitivity: AuditSensitivitySchema.default("internal"),

  /**
   * Details should contain only operational metadata.
   * Never place credentials, full documents, or unnecessary PII here.
   */
  details: z.record(z.string(), z.unknown()).optional(),
});

export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const AuditActorSchema = z.object({
  actorId: z.string().min(1).max(200),
  role: z.enum([
    "resident",
    "case_worker",
    "agency_worker",
    "agency_admin",
    "oversight",
    "platform_admin",
    "system",
  ]),
  residentId: z.string().min(1).max(200).optional(),
  agencyId: z.string().min(1).max(200).optional(),
});

export type AuditActor = z.infer<typeof AuditActorSchema>;

export const AuditTimelineQuerySchema = z.object({
  residentId: z.string().min(1).max(200).optional(),
  caseId: z.string().min(1).max(200).optional(),
  correlationId: z.string().min(1).max(200).optional(),
  requestId: z.string().min(1).max(200).optional(),
  traceId: z.string().min(1).max(200).optional(),

  sourceService: z.string().min(1).max(120).optional(),
  eventType: z.string().min(1).max(160).optional(),

  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),

  limit: z.number().int().min(1).max(1000).default(100),
  offset: z.number().int().min(0).max(100000).default(0),

  includeDetails: z.boolean().default(false),
});

export type AuditTimelineQuery = z.infer<
  typeof AuditTimelineQuerySchema
>;

export const AuditTimelineResultSchema = z.object({
  events: z.array(AuditEventSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  firstEventAt: z.string().datetime({ offset: true }).nullable(),
  lastEventAt: z.string().datetime({ offset: true }).nullable(),
  sourceServices: z.array(z.string()),
  correlationIds: z.array(z.string()),
});

export type AuditTimelineResult = z.infer<
  typeof AuditTimelineResultSchema
>;

export class AuditCorrelationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_INPUT"
      | "ACCESS_DENIED"
      | "NOT_FOUND"
      | "INVALID_DATE_RANGE"
      | "REPOSITORY_FAILURE",
  ) {
    super(message);
    this.name = "AuditCorrelationError";
  }
}

export interface AuditEventRepository {
  /**
   * Implementations must make eventId unique.
   * Repeated identical event IDs must be handled idempotently.
   */
  append(event: AuditEvent): Promise<void>;

  query(
    query: AuditTimelineQuery,
  ): Promise<{
    events: AuditEvent[];
    total: number;
  }>;

  findByEventId(eventId: string): Promise<AuditEvent | null>;
}

export interface AuditCorrelationAuditWriter {
  write(input: {
    auditId: string;
    action: "AUDIT_EVENT_APPENDED" | "AUDIT_TIMELINE_ACCESSED";
    actorId: string;
    actorRole: string;
    occurredAt: string;
    targetId?: string;
    metadata: Record<string, string | number | boolean>;
  }): Promise<void>;
}

export interface AuditCorrelatorDependencies {
  repository: AuditEventRepository;
  auditWriter?: AuditCorrelationAuditWriter;
  idGenerator?: () => string;
  clock?: () => Date;
}

const PRIVILEGED_ROLES = new Set([
  "agency_admin",
  "oversight",
  "platform_admin",
  "system",
]);

const STAFF_ROLES = new Set([
  "case_worker",
  "agency_worker",
  "agency_admin",
  "oversight",
  "platform_admin",
  "system",
]);

function sanitizeEvent(
  event: AuditEvent,
  includeDetails: boolean,
): AuditEvent {
  const safeEvent = { ...event };

  if (!includeDetails) {
    delete safeEvent.details;
  }

  return safeEvent;
}

function compareEvents(
  left: AuditEvent,
  right: AuditEvent,
): number {
  const timeDifference =
    Date.parse(left.occurredAt) - Date.parse(right.occurredAt);

  if (timeDifference !== 0) {
    return timeDifference;
  }

  return left.eventId.localeCompare(right.eventId);
}

export class AuditCorrelator {
  private readonly repository: AuditEventRepository;
  private readonly auditWriter?: AuditCorrelationAuditWriter;
  private readonly idGenerator: () => string;
  private readonly clock: () => Date;

  constructor(dependencies: AuditCorrelatorDependencies) {
    this.repository = dependencies.repository;
    this.auditWriter = dependencies.auditWriter;
    this.idGenerator =
      dependencies.idGenerator ?? randomUUID;
    this.clock = dependencies.clock ?? (() => new Date());
  }

  private authorize(
    actor: AuditActor,
    query: AuditTimelineQuery,
  ): void {
    if (actor.role === "resident") {
      if (
        !actor.residentId ||
        !query.residentId ||
        actor.residentId !== query.residentId
      ) {
        throw new AuditCorrelationError(
          "Residents may only access their own explicitly scoped audit timeline.",
          "ACCESS_DENIED",
        );
      }

      return;
    }

    if (!STAFF_ROLES.has(actor.role)) {
      throw new AuditCorrelationError(
        "The actor is not authorized to access audit timelines.",
        "ACCESS_DENIED",
      );
    }

    if (
      query.includeDetails &&
      !PRIVILEGED_ROLES.has(actor.role)
    ) {
      throw new AuditCorrelationError(
        "Detailed audit metadata requires an oversight or administrative role.",
        "ACCESS_DENIED",
      );
    }

    if (
      actor.role === "case_worker" &&
      !query.caseId &&
      !query.residentId
    ) {
      throw new AuditCorrelationError(
        "Case workers must provide a resident or case scope.",
        "ACCESS_DENIED",
      );
    }

    if (
      actor.role === "agency_worker" &&
      !query.residentId &&
      !query.caseId
    ) {
      throw new AuditCorrelationError(
        "Agency workers must provide a resident or case scope.",
        "ACCESS_DENIED",
      );
    }
  }

  async append(
    input: AuditEvent,
    actorInput: AuditActor,
  ): Promise<void> {
    const event = AuditEventSchema.parse(input);
    const actor = AuditActorSchema.parse(actorInput);

    if (
      actor.role !== "system" &&
      actor.actorId !== event.actorId
    ) {
      throw new AuditCorrelationError(
        "The supplied actor does not match the event actor.",
        "ACCESS_DENIED",
      );
    }

    if (
      actor.role === "resident" &&
      (
        !actor.residentId ||
        event.residentId !== actor.residentId
      )
    ) {
      throw new AuditCorrelationError(
        "A resident cannot append an event for another resident.",
        "ACCESS_DENIED",
      );
    }

    try {
      await this.repository.append(event);

      await this.auditWriter?.write({
        auditId: this.idGenerator(),
        action: "AUDIT_EVENT_APPENDED",
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: this.clock().toISOString(),
        targetId: event.eventId,
        metadata: {
          sourceService: event.sourceService,
          eventType: event.eventType,
          outcome: event.outcome,
        },
      });
    } catch {
      throw new AuditCorrelationError(
        "The audit event could not be persisted or acknowledged.",
        "REPOSITORY_FAILURE",
      );
    }
  }

  async searchTimeline(
    queryInput: AuditTimelineQuery,
    actorInput: AuditActor,
  ): Promise<AuditTimelineResult> {
    const query = AuditTimelineQuerySchema.parse(queryInput);
    const actor = AuditActorSchema.parse(actorInput);

    if (
      query.from &&
      query.to &&
      Date.parse(query.from) > Date.parse(query.to)
    ) {
      throw new AuditCorrelationError(
        "The timeline start date must not be later than its end date.",
        "INVALID_DATE_RANGE",
      );
    }

    this.authorize(actor, query);

    try {
      const result = await this.repository.query(query);

      const sortedEvents = [...result.events]
        .sort(compareEvents)
        .map((event) =>
          sanitizeEvent(
            AuditEventSchema.parse(event),
            query.includeDetails,
          ),
        );

      const sourceServices = [
        ...new Set(sortedEvents.map((event) => event.sourceService)),
      ].sort();

      const correlationIds = [
        ...new Set(
          sortedEvents
            .map((event) => event.correlationId)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort();

      const firstEventAt =
        sortedEvents[0]?.occurredAt ?? null;

      const lastEventAt =
        sortedEvents.at(-1)?.occurredAt ?? null;

      await this.auditWriter?.write({
        auditId: this.idGenerator(),
        action: "AUDIT_TIMELINE_ACCESSED",
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: this.clock().toISOString(),
        metadata: {
          returnedEvents: sortedEvents.length,
          requestedLimit: query.limit,
          requestedOffset: query.offset,
        },
      });

      return AuditTimelineResultSchema.parse({
        events: sortedEvents,
        total: result.total,
        limit: query.limit,
        offset: query.offset,
        firstEventAt,
        lastEventAt,
        sourceServices,
        correlationIds,
      });
    } catch (error) {
      if (error instanceof AuditCorrelationError) {
        throw error;
      }

      throw new AuditCorrelationError(
        "The audit timeline could not be retrieved.",
        "REPOSITORY_FAILURE",
      );
    }
  }

  async getTimelineForEvent(
    eventId: string,
    actorInput: AuditActor,
  ): Promise<AuditTimelineResult> {
    const actor = AuditActorSchema.parse(actorInput);

    if (!eventId.trim()) {
      throw new AuditCorrelationError(
        "An event identifier is required.",
        "INVALID_INPUT",
      );
    }

    let seed: AuditEvent | null;

    try {
      seed = await this.repository.findByEventId(eventId);
    } catch {
      throw new AuditCorrelationError(
        "The requested audit event could not be retrieved.",
        "REPOSITORY_FAILURE",
      );
    }

    if (!seed) {
      throw new AuditCorrelationError(
        "The requested audit event was not found.",
        "NOT_FOUND",
      );
    }

    const query: AuditTimelineQuery = {
      ...(seed.residentId
        ? { residentId: seed.residentId }
        : {}),
      ...(seed.caseId ? { caseId: seed.caseId } : {}),
      ...(seed.correlationId
        ? { correlationId: seed.correlationId }
        : {}),
      ...(seed.requestId ? { requestId: seed.requestId } : {}),
      ...(seed.traceId ? { traceId: seed.traceId } : {}),
      limit: 1000,
      offset: 0,
      includeDetails: false,
    };

    if (
      !query.residentId &&
      !query.caseId &&
      !query.correlationId &&
      !query.requestId &&
      !query.traceId
    ) {
      query.correlationId = seed.eventId;
    }

    return this.searchTimeline(query, actor);
  }
}
