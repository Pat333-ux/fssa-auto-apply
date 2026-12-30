
import { z } from "zod";

export const DeadLetterStatusSchema = z.enum([
  "QUARANTINED",
  "RETRY_SCHEDULED",
  "RETRYING",
  "RESOLVED",
  "DISCARDED",
]);

export const DeadLetterFailureCategorySchema = z.enum([
  "VALIDATION",
  "AUTHORIZATION",
  "DEPENDENCY_UNAVAILABLE",
  "TIMEOUT",
  "RATE_LIMIT",
  "DATABASE",
  "INTEGRATION",
  "UNKNOWN",
]);

export const DeadLetterRecordSchema = z.object({
  deadLetterId: z.string().trim().min(1).max(128),
  jobId: z.string().trim().min(1).max(128),
  queueName: z.string().trim().min(1).max(128),
  jobType: z.string().trim().min(1).max(128),
  residentId: z.string().trim().max(128).nullable(),
  payloadReference: z.string().trim().min(1).max(512),
  status: DeadLetterStatusSchema,
  failureCategory: DeadLetterFailureCategorySchema,
  failureCode: z.string().trim().min(1).max(128),
  failureMessage: z.string().trim().min(1).max(2000),
  attemptCount: z.number().int().nonnegative(),
  maximumAttempts: z.number().int().positive(),
  firstFailedAt: z.string().datetime({ offset: true }),
  lastFailedAt: z.string().datetime({ offset: true }),
  nextRetryAt: z.string().datetime({ offset: true }).nullable(),
  resolvedAt: z.string().datetime({ offset: true }).nullable(),
  resolvedBy: z.string().trim().max(128).nullable(),
  resolutionNote: z.string().trim().max(2000).nullable(),
  version: z.number().int().positive(),
}).superRefine((record, context) => {
  if (record.attemptCount > record.maximumAttempts) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["attemptCount"],
      message: "Attempt count cannot exceed maximum attempts.",
    });
  }

  if (
    record.status === "RETRY_SCHEDULED" &&
    !record.nextRetryAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["nextRetryAt"],
      message: "Scheduled retries require a retry timestamp.",
    });
  }

  if (
    ["RESOLVED", "DISCARDED"].includes(record.status) &&
    !record.resolvedAt
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resolvedAt"],
      message: "Final states require a resolution timestamp.",
    });
  }
});

export const DeadLetterActorSchema = z.object({
  actorId: z.string().trim().min(1).max(128),
  role: z.enum([
    "system",
    "case_worker",
    "agency_worker",
    "agency_admin",
    "oversight",
    "platform_admin",
  ]),
});

export const DeadLetterActionSchema = z.enum([
  "VIEW",
  "SCHEDULE_RETRY",
  "START_RETRY",
  "RESOLVE",
  "DISCARD",
]);

export const DeadLetterEventSchema = z.object({
  eventId: z.string().min(1),
  deadLetterId: z.string().min(1),
  eventType: z.enum([
    "DEAD_LETTER_CREATED",
    "DEAD_LETTER_RETRY_SCHEDULED",
    "DEAD_LETTER_RETRY_STARTED",
    "DEAD_LETTER_RESOLVED",
    "DEAD_LETTER_DISCARDED",
  ]),
  actorId: z.string().min(1),
  actorRole: DeadLetterActorSchema.shape.role,
  occurredAt: z.string().datetime({ offset: true }),
  details: z.record(z.string(), z.unknown()).default({}),
});

export type DeadLetterRecord = z.infer<
  typeof DeadLetterRecordSchema
>;

export type DeadLetterActor = z.infer<
  typeof DeadLetterActorSchema
>;

export type DeadLetterAction = z.infer<
  typeof DeadLetterActionSchema
>;

export type DeadLetterEvent = z.infer<
  typeof DeadLetterEventSchema
>;

const ACTION_ROLES: Record<DeadLetterAction, string[]> = {
  VIEW: [
    "case_worker",
    "agency_worker",
    "agency_admin",
    "oversight",
    "platform_admin",
  ],
  SCHEDULE_RETRY: ["agency_admin", "platform_admin"],
  START_RETRY: ["system", "platform_admin"],
  RESOLVE: ["agency_admin", "oversight", "platform_admin"],
  DISCARD: ["oversight", "platform_admin"],
};

export function evaluateDeadLetterAccess(
  actor: DeadLetterActor,
  action: DeadLetterAction,
): boolean {
  return ACTION_ROLES[action].includes(actor.role);
}

export function canTransitionDeadLetter(
  current: DeadLetterRecord["status"],
  next: DeadLetterRecord["status"],
): boolean {
  const transitions: Record<
    DeadLetterRecord["status"],
    DeadLetterRecord["status"][]
  > = {
    QUARANTINED: ["RETRY_SCHEDULED", "RESOLVED", "DISCARDED"],
    RETRY_SCHEDULED: ["RETRYING", "QUARANTINED", "DISCARDED"],
    RETRYING: ["QUARANTINED", "RESOLVED"],
    RESOLVED: [],
    DISCARDED: [],
  };

  return transitions[current].includes(next);
}

export interface DeadLetterRepository {
  findById(id: string): Promise<DeadLetterRecord | null>;

  create(record: DeadLetterRecord): Promise<void>;

  update(
    id: string,
    expectedVersion: number,
    record: DeadLetterRecord,
  ): Promise<boolean>;

  list(
    options: {
      status?: DeadLetterRecord["status"];
      queueName?: string;
      limit: number;
      offset: number;
    },
  ): Promise<DeadLetterRecord[]>;

  /**
   * Persists an audit event using the current repository transaction.
   * Production repositories implement this to guarantee atomic audit history.
   */
  appendAuditEvent?(event: DeadLetterEvent): Promise<void>;

  /**
   * Persists a retry delivery intent in the current transaction.
   * Queue publication is handled separately by an outbox dispatcher.
   */
  enqueueRetry?(input: {
    deadLetterId: string;
    attemptCount: number;
    jobId: string;
    queueName: string;
    jobType: string;
    payloadReference: string;
    runAt: string;
    idempotencyKey: string;
  }): Promise<void>;

  transaction<T>(
    operation: (repository: DeadLetterRepository) => Promise<T>,
  ): Promise<T>;
}

export interface DeadLetterAuditWriter {
  append(event: DeadLetterEvent): Promise<void>;
}

export interface DeadLetterQueueAdapter {
  scheduleRetry(input: {
    jobId: string;
    queueName: string;
    jobType: string;
    payloadReference: string;
    runAt: string;
    idempotencyKey: string;
  }): Promise<void>;
}

export interface DeadLetterManagerDependencies {
  repository: DeadLetterRepository;
  audit: DeadLetterAuditWriter;
  queue: DeadLetterQueueAdapter;
  createId?: () => string;
  now?: () => Date;
  retryDelaySeconds?: number;
}

export class DeadLetterManagerError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "INVALID_TRANSITION"
      | "VERSION_CONFLICT"
      | "VALIDATION_ERROR"
      | "QUEUE_FAILURE",
  ) {
    super(message);
    this.name = "DeadLetterManagerError";
  }
}

export class DeadLetterManager {
  private readonly repository: DeadLetterRepository;
  private readonly audit: DeadLetterAuditWriter;
  private readonly queue: DeadLetterQueueAdapter;
  private readonly createId: () => string;
  private readonly now: () => Date;
  private readonly retryDelaySeconds: number;

  constructor(dependencies: DeadLetterManagerDependencies) {
    this.repository = dependencies.repository;
    this.audit = dependencies.audit;
    this.queue = dependencies.queue;
    this.createId =
      dependencies.createId ?? (() => crypto.randomUUID());
    this.now = dependencies.now ?? (() => new Date());
    this.retryDelaySeconds =
      dependencies.retryDelaySeconds ?? 300;

    if (
      !Number.isInteger(this.retryDelaySeconds) ||
      this.retryDelaySeconds < 1
    ) {
      throw new Error("retryDelaySeconds must be a positive integer.");
    }
  }

  async quarantine(
    input: Omit<
      DeadLetterRecord,
      | "deadLetterId"
      | "status"
      | "nextRetryAt"
      | "resolvedAt"
      | "resolvedBy"
      | "resolutionNote"
      | "version"
    >,
    actor: DeadLetterActor,
  ): Promise<DeadLetterRecord> {
    if (actor.role !== "system" && actor.role !== "platform_admin") {
      throw new DeadLetterManagerError(
        "Only the system or platform administrator may quarantine a failed job.",
        "FORBIDDEN",
      );
    }

    const now = this.now().toISOString();

    const record = DeadLetterRecordSchema.parse({
      ...input,
      deadLetterId: this.createId(),
      status: "QUARANTINED",
      nextRetryAt: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
      version: 1,
    });

    await this.repository.transaction(async (repository) => {
      await repository.create(record);

      await this.appendAudit(repository, {
        eventId: this.createId(),
        deadLetterId: record.deadLetterId,
        eventType: "DEAD_LETTER_CREATED",
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: now,
        details: {
          jobId: record.jobId,
          queueName: record.queueName,
          failureCategory: record.failureCategory,
          attemptCount: record.attemptCount,
        },
      });
    });

    return record;
  }

  async scheduleRetry(
    id: string,
    actor: DeadLetterActor,
    expectedVersion: number,
    runAt?: string,
  ): Promise<DeadLetterRecord> {
    this.assertAccess(actor, "SCHEDULE_RETRY");

    return this.repository.transaction(async (repository) => {
      const current = await this.requireRecord(repository, id);
      this.assertVersion(current, expectedVersion);
      this.assertTransition(current.status, "RETRY_SCHEDULED");

      const retryAt = runAt
        ? new Date(runAt)
        : new Date(
            this.now().getTime() +
            this.retryDelaySeconds * 1000,
          );

      if (
        Number.isNaN(retryAt.getTime()) ||
        retryAt.getTime() < this.now().getTime()
      ) {
        throw new DeadLetterManagerError(
          "Retry time must be a valid current or future timestamp.",
          "VALIDATION_ERROR",
        );
      }

      const updated = DeadLetterRecordSchema.parse({
        ...current,
        status: "RETRY_SCHEDULED",
        nextRetryAt: retryAt.toISOString(),
        version: current.version + 1,
      });

      const saved = await repository.update(
        id,
        current.version,
        updated,
      );

      if (!saved) {
        throw new DeadLetterManagerError(
          "The dead-letter record changed before the retry was scheduled.",
          "VERSION_CONFLICT",
        );
      }

      await this.appendAudit(repository, {
        eventId: this.createId(),
        deadLetterId: id,
        eventType: "DEAD_LETTER_RETRY_SCHEDULED",
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: this.now().toISOString(),
        details: {
          nextRetryAt: updated.nextRetryAt,
          version: updated.version,
        },
      });

      return updated;
    });
  }

  async startRetry(
    id: string,
    actor: DeadLetterActor,
    expectedVersion: number,
  ): Promise<DeadLetterRecord> {
    this.assertAccess(actor, "START_RETRY");

    return this.repository.transaction(async (repository) => {
      const current = await this.requireRecord(repository, id);
      this.assertVersion(current, expectedVersion);
      this.assertTransition(current.status, "RETRYING");

      if (
        !current.nextRetryAt ||
        new Date(current.nextRetryAt).getTime() > this.now().getTime()
      ) {
        throw new DeadLetterManagerError(
          "The retry is not due yet.",
          "VALIDATION_ERROR",
        );
      }

      if (current.attemptCount >= current.maximumAttempts) {
        throw new DeadLetterManagerError(
          "The maximum retry attempts have been reached.",
          "INVALID_TRANSITION",
        );
      }

      const updated = DeadLetterRecordSchema.parse({
        ...current,
        status: "RETRYING",
        attemptCount: current.attemptCount + 1,
        nextRetryAt: null,
        version: current.version + 1,
      });

      const saved = await repository.update(
        id,
        current.version,
        updated,
      );

      if (!saved) {
        throw new DeadLetterManagerError(
          "The dead-letter record changed before retry could start.",
          "VERSION_CONFLICT",
        );
      }

      const retryIntent = {
        deadLetterId: current.deadLetterId,
        attemptCount: updated.attemptCount,
        jobId: current.jobId,
        queueName: current.queueName,
        jobType: current.jobType,
        payloadReference: current.payloadReference,
        runAt: this.now().toISOString(),
        idempotencyKey: `${current.deadLetterId}:${updated.attemptCount}`,
      };

      if (repository.enqueueRetry) {
        await repository.enqueueRetry(retryIntent);
      } else {
        // Compatibility path for existing in-memory adapters.
        // Production repositories persist this intent transactionally.
        await this.queue.scheduleRetry(retryIntent);
      }

      await this.appendAudit(repository, {
        eventId: this.createId(),
        deadLetterId: id,
        eventType: "DEAD_LETTER_RETRY_STARTED",
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: this.now().toISOString(),
        details: {
          attemptCount: updated.attemptCount,
          version: updated.version,
        },
      });

      return updated;
    });
  }

  async resolve(
    id: string,
    actor: DeadLetterActor,
    expectedVersion: number,
    note: string,
  ): Promise<DeadLetterRecord> {
    this.assertAccess(actor, "RESOLVE");

    return this.finalize(
      id,
      actor,
      expectedVersion,
      "RESOLVED",
      "DEAD_LETTER_RESOLVED",
      note,
    );
  }

  async discard(
    id: string,
    actor: DeadLetterActor,
    expectedVersion: number,
    note: string,
  ): Promise<DeadLetterRecord> {
    this.assertAccess(actor, "DISCARD");

    return this.finalize(
      id,
      actor,
      expectedVersion,
      "DISCARDED",
      "DEAD_LETTER_DISCARDED",
      note,
    );
  }

  async get(
    id: string,
    actor: DeadLetterActor,
  ): Promise<DeadLetterRecord> {
    this.assertAccess(actor, "VIEW");
    return this.requireRecord(this.repository, id);
  }

  async list(
    actor: DeadLetterActor,
    options: {
      status?: DeadLetterRecord["status"];
      queueName?: string;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<DeadLetterRecord[]> {
    this.assertAccess(actor, "VIEW");

    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new DeadLetterManagerError(
        "Invalid pagination parameters.",
        "VALIDATION_ERROR",
      );
    }

    return this.repository.list({
      status: options.status,
      queueName: options.queueName,
      limit,
      offset,
    });
  }

  private async finalize(
    id: string,
    actor: DeadLetterActor,
    expectedVersion: number,
    status: "RESOLVED" | "DISCARDED",
    eventType:
      | "DEAD_LETTER_RESOLVED"
      | "DEAD_LETTER_DISCARDED",
    note: string,
  ): Promise<DeadLetterRecord> {
    const resolutionNote = z.string().trim().min(1).max(2000).parse(note);

    return this.repository.transaction(async (repository) => {
      const current = await this.requireRecord(repository, id);
      this.assertVersion(current, expectedVersion);
      this.assertTransition(current.status, status);

      const now = this.now().toISOString();

      const updated = DeadLetterRecordSchema.parse({
        ...current,
        status,
        nextRetryAt: null,
        resolvedAt: now,
        resolvedBy: actor.actorId,
        resolutionNote,
        version: current.version + 1,
      });

      const saved = await repository.update(
        id,
        current.version,
        updated,
      );

      if (!saved) {
        throw new DeadLetterManagerError(
          "The dead-letter record changed before finalization.",
          "VERSION_CONFLICT",
        );
      }

      await this.appendAudit(repository, {
        eventId: this.createId(),
        deadLetterId: id,
        eventType,
        actorId: actor.actorId,
        actorRole: actor.role,
        occurredAt: now,
        details: {
          resolutionNote,
          version: updated.version,
        },
      });

      return updated;
    });
  }

  private async appendAudit(
    repository: DeadLetterRepository,
    event: DeadLetterEvent,
  ): Promise<void> {
    if (repository.appendAuditEvent) {
      await repository.appendAuditEvent(event);
      return;
    }

    // Compatibility path for existing in-memory adapters.
    await this.audit.append(event);
  }

  private assertAccess(
    actor: DeadLetterActor,
    action: DeadLetterAction,
  ): void {
    if (!evaluateDeadLetterAccess(actor, action)) {
      throw new DeadLetterManagerError(
        "The actor is not authorized for this dead-letter operation.",
        "FORBIDDEN",
      );
    }
  }

  private assertVersion(
    record: DeadLetterRecord,
    expectedVersion: number,
  ): void {
    if (record.version !== expectedVersion) {
      throw new DeadLetterManagerError(
        "The record has changed. Reload it before continuing.",
        "VERSION_CONFLICT",
      );
    }
  }

  private assertTransition(
    current: DeadLetterRecord["status"],
    next: DeadLetterRecord["status"],
  ): void {
    if (!canTransitionDeadLetter(current, next)) {
      throw new DeadLetterManagerError(
        `Transition from ${current} to ${next} is not permitted.`,
        "INVALID_TRANSITION",
      );
    }
  }

  private async requireRecord(
    repository: DeadLetterRepository,
    id: string,
  ): Promise<DeadLetterRecord> {
    const record = await repository.findById(id);

    if (!record) {
      throw new DeadLetterManagerError(
        "Dead-letter record not found.",
        "NOT_FOUND",
      );
    }

    return record;
  }
}
