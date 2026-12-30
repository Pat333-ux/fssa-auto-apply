
import {
  AppealRecord as AppealRecordSchema,
  AppealEvidenceReference as AppealEvidenceReferenceSchema,
  type AppealAction,
  type AppealRecord,
  type CreateAppealRequest,
  type UpdateAppealRequest,
  type AppealActor,
  type AppealEvent,
  evaluateAppealAccess,
  canTransitionAppeal,
  isAppealResponseOverdue,
} from "../contracts/appeal.js";

import { z } from "zod";

const AppealIdSchema = z.string().trim().min(1).max(128);
const EvidenceIdSchema = z.string().trim().min(1).max(128);

export type AppealEvidenceReference = z.infer<typeof AppealEvidenceReferenceSchema>;

export interface AppealRepository {
  findById(appealId: string): Promise<AppealRecord | null>;

  findByResident(
    residentId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<AppealRecord[]>;

  create(record: AppealRecord): Promise<void>;

  update(
    appealId: string,
    expectedVersion: number,
    record: AppealRecord,
  ): Promise<boolean>;

  addEvidence(
    evidence: AppealEvidenceReference,
  ): Promise<void>;

  findEvidence(
    appealId: string,
  ): Promise<AppealEvidenceReference[]>;

  transaction<T>(
    operation: (repository: AppealRepository) => Promise<T>,
  ): Promise<T>;
}

export interface AppealAuditWriter {
  append(event: AppealEvent): Promise<void>;
}

export interface AppealClock {
  now(): Date;
}

export interface AppealIdGenerator {
  next(): string;
}

export interface AppealCoordinationDependencies {
  repository: AppealRepository;
  audit: AppealAuditWriter;
  clock?: AppealClock;
  ids?: AppealIdGenerator;
  defaultResponseWindowDays?: number;
}

export class AppealCoordinationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "INVALID_TRANSITION"
      | "VERSION_CONFLICT"
      | "VALIDATION_ERROR"
      | "INVALID_OPERATION",
  ) {
    super(message);
    this.name = "AppealCoordinationError";
  }
}

function defaultClock(): AppealClock {
  return { now: () => new Date() };
}

function defaultIds(): AppealIdGenerator {
  return { next: () => crypto.randomUUID() };
}

function isoNow(clock: AppealClock): string {
  return clock.now().toISOString();
}

function addDays(value: Date, days: number): string {
  const result = new Date(value);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString();
}

function assertAccess(
  actor: AppealActor,
  action: AppealAction,
  appeal: AppealRecord,
): void {
  const decision = evaluateAppealAccess({
    actor,
    action,
    appeal,
  });
  if (!decision.allowed) {
    throw new AppealCoordinationError(
      "The actor is not authorized to perform this appeal operation.",
      "FORBIDDEN",
    );
  }
}

function assertTransition(
  current: AppealRecord["status"],
  next: AppealRecord["status"],
): void {
  if (!canTransitionAppeal(current, next)) {
    throw new AppealCoordinationError(
      `Appeal transition from ${current} to ${next} is not permitted.`,
      "INVALID_TRANSITION",
    );
  }
}

export class AppealCoordinationService {
  private readonly repository: AppealRepository;
  private readonly audit: AppealAuditWriter;
  private readonly clock: AppealClock;
  private readonly ids: AppealIdGenerator;
  private readonly defaultResponseWindowDays: number;

  constructor(dependencies: AppealCoordinationDependencies) {
    this.repository = dependencies.repository;
    this.audit = dependencies.audit;
    this.clock = dependencies.clock ?? defaultClock();
    this.ids = dependencies.ids ?? defaultIds();

    const responseWindow =
      dependencies.defaultResponseWindowDays ?? 30;

    if (!Number.isInteger(responseWindow) || responseWindow < 1) {
      throw new Error(
        "defaultResponseWindowDays must be a positive integer.",
      );
    }

    this.defaultResponseWindowDays = responseWindow;
  }

  async createAppeal(
    residentId: string,
    actor: AppealActor,
    request: CreateAppealRequest,
  ): Promise<AppealRecord> {
    const now = isoNow(this.clock);
    const appealId = AppealIdSchema.parse(this.ids.next());

    const record = AppealRecordSchema.parse({
      appealId,
      residentId,
      program: request.program,
      appealType: request.appealType,
      relatedCaseId: request.relatedCaseId ?? null,
      relatedDecisionId: request.relatedDecisionId ?? null,
      agencyReference: null,
      status: "DRAFT",
      priority: "NORMAL",
      title: request.title,
      residentStatement: request.residentStatement,
      requestedOutcome: request.requestedOutcome,
      submissionChannel: request.submissionChannel ?? "ONLINE",
      submittedAt: null,
      acknowledgedAt: null,
      responseDueAt: null,
      hearingAt: null,
      decisionIssuedAt: null,
      outcome: "PENDING",
      decisionSummary: null,
      assignedActorId: null,
      createdAt: now,
      updatedAt: now,
      closedAt: null,
      version: 1,
    });

    assertAccess(actor, "CREATE", record);

    await this.repository.transaction(async (repository) => {
      await repository.create(record);

      await this.audit.append({
        eventId: this.ids.next(),
        appealId,
        residentId: record.residentId,
        eventType: "APPEAL_CREATED",
        previousStatus: null,
        newStatus: null,
        actorId: actor.actorId,
        actorType: actor.actorType,
        occurredAt: now,
        metadata: {
          program: record.program,
          appealType: record.appealType,
        },
      });
    });

    return record;
  }

  async submitAppeal(
    appealId: string,
    actor: AppealActor,
  ): Promise<AppealRecord> {
    return this.changeStatus(
      appealId,
      actor,
      "SUBMIT",
      "SUBMITTED",
      "APPEAL_SUBMITTED",
      (record, now) => ({
        ...record,
        submittedAt: now,
        responseDueAt: addDays(
          this.clock.now(),
          this.defaultResponseWindowDays,
        ),
      }),
    );
  }

  async acknowledgeAppeal(
    appealId: string,
    actor: AppealActor,
  ): Promise<AppealRecord> {
    return this.changeStatus(
      appealId,
      actor,
      "UPDATE",
      "ACKNOWLEDGED",
      "APPEAL_ACKNOWLEDGED",
      (record, now) => ({
        ...record,
        acknowledgedAt: now,
      }),
    );
  }

  async updateAppeal(
    actor: AppealActor,
    request: UpdateAppealRequest,
  ): Promise<AppealRecord> {
    return this.repository.transaction(async (repository) => {
      const current = await this.requireAppeal(
        repository,
        request.appealId,
      );

      assertAccess(actor, "UPDATE", current);

      if (current.version !== request.expectedVersion) {
        throw new AppealCoordinationError(
          "The appeal has changed. Reload it before updating.",
          "VERSION_CONFLICT",
        );
      }

      assertTransition(current.status, request.status);

      const now = isoNow(this.clock);

      const updated = AppealRecordSchema.parse({
        ...current,
        status: request.status,
        priority: request.priority ?? current.priority,
        assignedActorId:
          request.assignedActorId === undefined
            ? current.assignedActorId
            : request.assignedActorId,
        responseDueAt:
          request.responseDueAt === undefined
            ? current.responseDueAt
            : request.responseDueAt,
        hearingAt:
          request.hearingAt === undefined
            ? current.hearingAt
            : request.hearingAt,
        outcome: request.outcome ?? current.outcome,
        decisionSummary:
          request.decisionSummary ?? current.decisionSummary,
        decisionIssuedAt:
          request.status === "DECISION_ISSUED"
            ? now
            : current.decisionIssuedAt,
        closedAt:
          request.status === "CLOSED"
            ? now
            : current.closedAt,
        updatedAt: now,
        version: current.version + 1,
      });

      const saved = await repository.update(
        current.appealId,
        current.version,
        updated,
      );

      if (!saved) {
        throw new AppealCoordinationError(
          "The appeal was updated by another process.",
          "VERSION_CONFLICT",
        );
      }

      await this.audit.append({
        eventId: this.ids.next(),
        appealId: current.appealId,
        residentId: current.residentId,
        previousStatus: current.status,
        newStatus: request.status,
        eventType: this.eventForStatus(request.status),
        actorId: actor.actorId,
        actorType: actor.actorType,
        occurredAt: now,
        metadata: {
          previousStatus: current.status,
          newStatus: updated.status,
          version: updated.version,
        },
      });

      return updated;
    });
  }

  async addEvidenceReference(
    appealId: string,
    residentId: string,
    actor: AppealActor,
    documentId: string,
    description: string,
  ): Promise<AppealEvidenceReference> {
    const parsedAppealId = AppealIdSchema.parse(appealId);
    const parsedEvidenceId = EvidenceIdSchema.parse(this.ids.next());

    let evidence!: AppealEvidenceReference;

    await this.repository.transaction(async (repository) => {
      const appeal = await this.requireAppeal(
        repository,
        parsedAppealId,
      );

      assertAccess(actor, "ADD_EVIDENCE", appeal);

      if (appeal.residentId !== residentId) {
        throw new AppealCoordinationError(
          "The evidence resident does not match the appeal resident.",
          "FORBIDDEN",
        );
      }

      if (
        appeal.status === "CLOSED" ||
        appeal.status === "WITHDRAWN"
      ) {
        throw new AppealCoordinationError(
          "Evidence cannot be added to a closed or withdrawn appeal.",
          "INVALID_OPERATION",
        );
      }

      evidence = AppealEvidenceReferenceSchema.parse({
        evidenceId: parsedEvidenceId,
        appealId: parsedAppealId,
        evidenceType: "OTHER",
        storageReference: documentId,
        description: description || null,
        submittedBy: actor.actorId,
        submittedAt: isoNow(this.clock),
        verified: false,
        verifiedBy: null,
        verifiedAt: null,
      });

      await repository.addEvidence(evidence);

      await this.audit.append({
        eventId: this.ids.next(),
        appealId: parsedAppealId,
        residentId: appeal.residentId,
        eventType: "APPEAL_EVIDENCE_ADDED",
        previousStatus: null,
        newStatus: null,
        actorId: actor.actorId,
        actorType: actor.actorType,
        occurredAt: evidence.submittedAt,
        metadata: {
          evidenceId: evidence.evidenceId,
        },
      });
    });

    return evidence;
  }

  async getAppeal(
    appealId: string,
    actor: AppealActor,
  ): Promise<AppealRecord> {
    const appeal = await this.requireAppeal(
      this.repository,
      AppealIdSchema.parse(appealId),
    );

    assertAccess(actor, "VIEW", appeal);
    return appeal;
  }

  async listResidentAppeals(
    residentId: string,
    actor: AppealActor,
    options: { limit?: number; offset?: number } = {},
  ): Promise<AppealRecord[]> {
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new AppealCoordinationError(
        "Invalid pagination parameters.",
        "VALIDATION_ERROR",
      );
    }

    const appeals = await this.repository.findByResident(residentId, {
      limit,
      offset,
    });

    if (appeals.length === 0) {
      const residentOwnsRequestedScope =
        actor.actorType === "RESIDENT" &&
        actor.residentId === residentId;

      const staffCanView =
        actor.actorType === "CASE_WORKER" ||
        actor.actorType === "AGENCY_WORKER" ||
        actor.actorType === "OVERSIGHT" ||
        actor.actorType === "HEARING_OFFICER";

      if (!residentOwnsRequestedScope && !staffCanView) {
        throw new AppealCoordinationError(
          "The actor is not authorized to view this resident's appeals.",
          "FORBIDDEN",
        );
      }

      return appeals;
    }

    for (const appeal of appeals) {
      if (appeal.residentId !== residentId) {
        throw new AppealCoordinationError(
          "The repository returned an appeal outside the requested resident scope.",
          "FORBIDDEN",
        );
      }

      assertAccess(actor, "VIEW", appeal);
    }

    return appeals;
  }

  async escalateOverdueAppeal(
    appealId: string,
    actor: AppealActor,
  ): Promise<AppealRecord> {
    return this.repository.transaction(async (repository) => {
      const current = await this.requireAppeal(
        repository,
        AppealIdSchema.parse(appealId),
      );

      assertAccess(actor, "ESCALATE", current);

      if (!isAppealResponseOverdue(current, this.clock.now())) {
        throw new AppealCoordinationError(
          "The appeal is not currently overdue.",
          "INVALID_OPERATION",
        );
      }

      const now = isoNow(this.clock);
      const updated = AppealRecordSchema.parse({
        ...current,
        priority: "HIGH",
        updatedAt: now,
        version: current.version + 1,
      });

      const saved = await repository.update(
        current.appealId,
        current.version,
        updated,
      );

      if (!saved) {
        throw new AppealCoordinationError(
          "The appeal changed before escalation could be saved.",
          "VERSION_CONFLICT",
        );
      }

      await this.audit.append({
        eventId: this.ids.next(),
        appealId: current.appealId,
        residentId: current.residentId,
        eventType: "APPEAL_ESCALATED",
        previousStatus: null,
        newStatus: null,
        actorId: actor.actorId,
        actorType: actor.actorType,
        occurredAt: now,
        metadata: {
          reason: "RESPONSE_DEADLINE_OVERDUE",
          previousPriority: current.priority,
          newPriority: updated.priority,
        },
      });

      return updated;
    });
  }

  async listEvidence(
    appealId: string,
    actor: AppealActor,
  ): Promise<AppealEvidenceReference[]> {
    const appeal = await this.requireAppeal(
      this.repository,
      AppealIdSchema.parse(appealId),
    );

    assertAccess(actor, "VIEW", appeal);

    return this.repository.findEvidence(appeal.appealId);
  }

  private async changeStatus(
    appealId: string,
    actor: AppealActor,
    action: AppealAction,
    nextStatus: AppealRecord["status"],
    eventType: AppealEvent["eventType"],
    enrich: (
      record: AppealRecord,
      now: string,
    ) => Partial<AppealRecord>,
  ): Promise<AppealRecord> {
    return this.repository.transaction(async (repository) => {
      const current = await this.requireAppeal(
        repository,
        AppealIdSchema.parse(appealId),
      );

      assertAccess(actor, action, current);
      assertTransition(current.status, nextStatus);

      const now = isoNow(this.clock);
      const updated = AppealRecordSchema.parse({
        ...current,
        ...enrich(current, now),
        status: nextStatus,
        updatedAt: now,
        version: current.version + 1,
      });

      const saved = await repository.update(
        current.appealId,
        current.version,
        updated,
      );

      if (!saved) {
        throw new AppealCoordinationError(
          "The appeal was updated by another process.",
          "VERSION_CONFLICT",
        );
      }

      await this.audit.append({
        eventId: this.ids.next(),
        previousStatus: current.status,
        newStatus: updated.status,
        appealId: current.appealId,
        residentId: current.residentId,
        eventType,
        actorId: actor.actorId,
        actorType: actor.actorType,
        occurredAt: now,
        metadata: {
          previousStatus: current.status,
          newStatus: updated.status,
          version: updated.version,
        },
      });

      return updated;
    });
  }

  private async requireAppeal(
    repository: AppealRepository,
    appealId: string,
  ): Promise<AppealRecord> {
    const appeal = await repository.findById(appealId);

    if (!appeal) {
      throw new AppealCoordinationError(
        "Appeal not found.",
        "NOT_FOUND",
      );
    }

    return appeal;
  }

  private eventForStatus(
    status: AppealRecord["status"],
  ): AppealEvent["eventType"] {
    const events: Record<
      AppealRecord["status"],
      AppealEvent["eventType"]
    > = {
      DRAFT: "APPEAL_UPDATED",
      REQUESTED: "APPEAL_UPDATED",
      SUBMITTED: "APPEAL_SUBMITTED",
      ACKNOWLEDGED: "APPEAL_ACKNOWLEDGED",
      UNDER_REVIEW: "APPEAL_UPDATED",
      HEARING_SCHEDULED: "APPEAL_HEARING_SCHEDULED",
      DECISION_ISSUED: "APPEAL_DECISION_ISSUED",
      WITHDRAWN: "APPEAL_WITHDRAWN",
      CLOSED: "APPEAL_CLOSED",
    };

    return events[status];
  }
}
