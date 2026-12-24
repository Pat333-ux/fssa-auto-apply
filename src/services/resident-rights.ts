// src/services/resident-rights.ts

import {
  ResidentRightRequest,
  CreateResidentRightRequest,
  UpdateResidentRightRequest,
  ResidentRightActor,
  ResidentRightEvent,
  evaluateResidentRightAccess,
  validateResidentRightUpdate,
  canTransitionResidentRight,
  isResidentRightOverdue
} from "../contracts/resident-rights.js";

import type {
  z
} from "zod";

export type RightsRequest =
  z.infer<typeof ResidentRightRequest>;

export type RightsActor =
  z.infer<typeof ResidentRightActor>;

export type RightsEvent =
  z.infer<typeof ResidentRightEvent>;

export type CreateRightsInput =
  z.infer<typeof CreateResidentRightRequest>;

export type UpdateRightsInput =
  z.infer<typeof UpdateResidentRightRequest>;

export type RightsEventType =
  z.infer<typeof ResidentRightEvent>["eventType"];

export interface RightsTransaction {
  findByIdForUpdate(
    requestId: string
  ): Promise<RightsRequest | null>;

  insert(
    request: RightsRequest
  ): Promise<void>;

  replace(
    request: RightsRequest
  ): Promise<void>;

  findByResident(
    residentId: string
  ): Promise<RightsRequest[]>;

  findOpenRequests(
    before: string
  ): Promise<RightsRequest[]>;

  appendEvent(
    event: RightsEvent
  ): Promise<void>;
}

export interface RightsRepository {
  transaction<T>(
    operation: (
      tx: RightsTransaction
    ) => Promise<T>
  ): Promise<T>;
}

export interface RightsServiceDependencies {
  repository: RightsRepository;
  clock?: () => Date;
  createId?: () => string;
  defaultDueDays?: number;
}

export interface CreateRightsCommand {
  actor: unknown;
  input: unknown;
}

export interface UpdateRightsCommand {
  actor: unknown;
  input: unknown;
}

export interface RightsResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export class ResidentRightsError extends Error {
  constructor(
    public readonly code:
      | "INVALID_ACTOR"
      | "INVALID_REQUEST"
      | "ACCESS_DENIED"
      | "NOT_FOUND"
      | "VERSION_CONFLICT"
      | "INVALID_TRANSITION"
      | "RESOLUTION_REQUIRED"
      | "INVALID_TIME",
    message: string
  ) {
    super(message);
    this.name = "ResidentRightsError";
  }
}

export class ResidentRightsService {
  private readonly repository: RightsRepository;
  private readonly clock: () => Date;
  private readonly createId: () => string;
  private readonly defaultDueDays: number;

  constructor(
    dependencies: RightsServiceDependencies
  ) {
    this.repository = dependencies.repository;
    this.clock = dependencies.clock ?? (() => new Date());

    this.createId =
      dependencies.createId ??
      (() => crypto.randomUUID());

    this.defaultDueDays =
      dependencies.defaultDueDays ?? 5;

    if (
      !Number.isInteger(this.defaultDueDays) ||
      this.defaultDueDays < 1 ||
      this.defaultDueDays > 90
    ) {
      throw new Error(
        "defaultDueDays must be between 1 and 90."
      );
    }
  }

  private now(): Date {
    const value = this.clock();

    if (!Number.isFinite(value.getTime())) {
      throw new ResidentRightsError(
        "INVALID_TIME",
        "System clock returned an invalid date."
      );
    }

    return value;
  }

  private validateActor(
    input: unknown
  ): RightsActor {
    const result = ResidentRightActor.safeParse(input);

    if (!result.success) {
      throw new ResidentRightsError(
        "INVALID_ACTOR",
        "Authenticated actor context is invalid."
      );
    }

    return result.data;
  }

  private validateRequest(
    input: unknown
  ): RightsRequest {
    const result = ResidentRightRequest.safeParse(input);

    if (!result.success) {
      throw new ResidentRightsError(
        "INVALID_REQUEST",
        "Resident rights request failed validation."
      );
    }

    return result.data;
  }

  private makeEvent(
    request: RightsRequest,
    actor: RightsActor,
    eventType: RightsEventType,
    occurredAt: string,
    previousStatus: RightsRequest["status"] | null,
    newStatus: RightsRequest["status"] | null
  ): RightsEvent {
    return ResidentRightEvent.parse({
      eventId: this.createId(),
      requestId: request.requestId,
      residentId: request.residentId,
      eventType,
      actorId: actor.actorId,
      actorType: actor.actorType,
      occurredAt,
      previousStatus,
      newStatus,
      metadata: {}
    });
  }

  private authorize(
    actor: RightsActor,
    action: Parameters<
      typeof evaluateResidentRightAccess
    >[0] extends { action: infer A }
      ? A
      : never,
    request: RightsRequest
  ): void {
    const decision = evaluateResidentRightAccess({
      actor,
      action,
      request
    });

    if (!decision.allowed) {
      throw new ResidentRightsError(
        "ACCESS_DENIED",
        `Resident rights access denied: ${decision.reason}`
      );
    }
  }

  /**
   * Submit a resident rights request.
   *
   * Resident identity comes from authenticated
   * server-side actor context, not request input.
   */
  async createRequest(
    command: CreateRightsCommand
  ): Promise<RightsRequest> {
    const actor = this.validateActor(command.actor);

    if (
      actor.actorType !== "RESIDENT" ||
      !actor.residentId
    ) {
      throw new ResidentRightsError(
        "ACCESS_DENIED",
        "Only an authenticated resident can submit this request."
      );
    }

    const input = CreateResidentRightRequest.safeParse(
      command.input
    );

    if (!input.success) {
      throw new ResidentRightsError(
        "INVALID_REQUEST",
        "Request submission failed validation."
      );
    }

    const now = this.now();
    const timestamp = now.toISOString();

    const dueAt = new Date(
      now.getTime() +
      this.defaultDueDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const request = this.validateRequest({
      requestId: this.createId(),
      residentId: actor.residentId,
      rightType: input.data.rightType,
      category: input.data.category,
      status: "OPEN",
      priority: "NORMAL",
      description: input.data.description,
      relatedCaseId:
        input.data.relatedCaseId ?? null,
      relatedDecisionId:
        input.data.relatedDecisionId ?? null,
      assignedActorId: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      dueAt,
      resolvedAt: null,
      resolutionSummary: null,
      version: 0
    });

    this.authorize(actor, "SUBMIT", request);

    return this.repository.transaction(async (tx) => {
      await tx.insert(request);

      await tx.appendEvent(
        this.makeEvent(
          request,
          actor,
          "RIGHT_REQUEST_CREATED",
          timestamp,
          null,
          "OPEN"
        )
      );

      return request;
    });
  }

  /**
   * Retrieve a resident rights request.
   */
  async getRequest(
    requestId: string,
    actorInput: unknown
  ): Promise<RightsRequest> {
    const actor = this.validateActor(actorInput);

    return this.repository.transaction(async (tx) => {
      const request = await tx.findByIdForUpdate(requestId);

      if (!request) {
        throw new ResidentRightsError(
          "NOT_FOUND",
          "Resident rights request not found."
        );
      }

      const validated = this.validateRequest(request);

      this.authorize(actor, "VIEW", validated);

      return validated;
    });
  }

  /**
   * List requests belonging to the authenticated resident.
   */
  async getResidentRequests(
    residentId: string,
    actorInput: unknown
  ): Promise<RightsRequest[]> {
    const actor = this.validateActor(actorInput);

    if (
      actor.actorType !== "RESIDENT" ||
      actor.residentId !== residentId
    ) {
      throw new ResidentRightsError(
        "ACCESS_DENIED",
        "Resident ownership verification failed."
      );
    }

    return this.repository.transaction(async (tx) => {
      const requests = await tx.findByResident(residentId);

      return requests.map((request) => {
        const validated = this.validateRequest(request);
        this.authorize(actor, "VIEW", validated);
        return validated;
      });
    });
  }

  /**
   * Administrative request update.
   *
   * Version checking prevents overwriting another
   * administrator's concurrent changes.
   */
  async updateRequest(
    command: UpdateRightsCommand
  ): Promise<RightsRequest> {
    const actor = this.validateActor(command.actor);

    const input = UpdateResidentRightRequest.safeParse(
      command.input
    );

    if (!input.success) {
      throw new ResidentRightsError(
        "INVALID_REQUEST",
        "Administrative update is invalid."
      );
    }

    const now = this.now().toISOString();

    return this.repository.transaction(async (tx) => {
      const existing = await tx.findByIdForUpdate(
        input.data.requestId
      );

      if (!existing) {
        throw new ResidentRightsError(
          "NOT_FOUND",
          "Resident rights request not found."
        );
      }

      const current = this.validateRequest(existing);

      const validation = validateResidentRightUpdate(
        current,
        input.data
      );

      if (!validation.valid) {
        const code =
          validation.reason === "VERSION_CONFLICT"
            ? "VERSION_CONFLICT"
            : validation.reason === "RESOLUTION_REQUIRED"
              ? "RESOLUTION_REQUIRED"
              : "INVALID_TRANSITION";

        throw new ResidentRightsError(
          code,
          `Administrative update rejected: ${validation.reason}`
        );
      }

      const nextStatus = input.data.status;

      const action =
        nextStatus === "RESOLVED"
          ? "RESOLVE"
          : nextStatus === "CLOSED"
            ? "CLOSE"
            : nextStatus === "IN_REVIEW"
              ? "UPDATE"
              : nextStatus === "ACTION_REQUIRED"
                ? "UPDATE"
                : nextStatus === "ACKNOWLEDGED"
                  ? "ACKNOWLEDGE"
                  : "UPDATE";

      this.authorize(actor, action, current);

      if (
        input.data.assignedActorId !== undefined
      ) {
        this.authorize(actor, "ASSIGN", current);
      }

      const changedStatus =
        current.status !== nextStatus;

      const isResolving =
        nextStatus === "RESOLVED";

      const isClosing =
        nextStatus === "CLOSED";

      const isReopening =
        ["RESOLVED", "CLOSED"].includes(current.status) &&
        nextStatus === "IN_REVIEW";

      const updated = this.validateRequest({
        ...current,
        status: nextStatus,
        assignedActorId:
          input.data.assignedActorId ??
          current.assignedActorId,
        updatedAt: now,
        resolvedAt:
          isResolving || isClosing
            ? now
            : isReopening
              ? null
              : current.resolvedAt,
        resolutionSummary:
          input.data.resolutionSummary ??
          (
            isReopening
              ? null
              : current.resolutionSummary
          ),
        version: current.version + 1
      });

      if (
        changedStatus &&
        !canTransitionResidentRight(
          current.status,
          nextStatus
        )
      ) {
        throw new ResidentRightsError(
          "INVALID_TRANSITION",
          "Requested status transition is not allowed."
        );
      }

      await tx.replace(updated);

      const eventType: RightsEventType =
        isResolving
          ? "RIGHT_REQUEST_RESOLVED"
          : isClosing
            ? "RIGHT_REQUEST_CLOSED"
            : isReopening
              ? "RIGHT_REQUEST_REOPENED"
              : input.data.assignedActorId !== undefined
                ? "RIGHT_REQUEST_ASSIGNED"
                : nextStatus === "ACKNOWLEDGED"
                  ? "RIGHT_REQUEST_ACKNOWLEDGED"
                  : "RIGHT_REQUEST_UPDATED";

      await tx.appendEvent(
        this.makeEvent(
          updated,
          actor,
          eventType,
          now,
          current.status,
          updated.status
        )
      );

      return updated;
    });
  }

  /**
   * Escalate an overdue unresolved request.
   *
   * Escalation is an event, not an automatic
   * legal determination or benefits decision.
   */
  async escalateOverdueRequest(
    requestId: string,
    actorInput: unknown
  ): Promise<RightsRequest> {
    const actor = this.validateActor(actorInput);

    return this.repository.transaction(async (tx) => {
      const existing = await tx.findByIdForUpdate(requestId);

      if (!existing) {
        throw new ResidentRightsError(
          "NOT_FOUND",
          "Resident rights request not found."
        );
      }

      const current = this.validateRequest(existing);

      this.authorize(actor, "ESCALATE", current);

      if (!isResidentRightOverdue(current, this.now())) {
        throw new ResidentRightsError(
          "INVALID_TRANSITION",
          "Request is not overdue."
        );
      }

      const now = this.now().toISOString();

      const updated = this.validateRequest({
        ...current,
        priority: "HIGH",
        updatedAt: now,
        version: current.version + 1
      });

      await tx.replace(updated);

      await tx.appendEvent(
        this.makeEvent(
          updated,
          actor,
          "RIGHT_REQUEST_ESCALATED",
          now,
          current.status,
          updated.status
        )
      );

      return updated;
    });
  }
}

export default ResidentRightsService;
