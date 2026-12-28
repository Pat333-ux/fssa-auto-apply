
import { createHmac, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";

import { ActionOrchestrator } from "./action-orchestrator.js";
import type {
  ResidentAction,
  ActionStatus
} from "./types.js";

import type {
  ActionEngineResult
} from "./runtime/action-engine.adapter.js";

/**
 * BEAST 3.0 — FSSA Action Engine Service
 *
 * Provides the application-facing service used by:
 * - Resident action routes
 * - Deadline event processing
 * - Action lifecycle transitions
 *
 * The orchestrator evaluates actions and lifecycle rules.
 * Prisma persists action, recommendation, and processed-event records.
 */

export interface ActionEngineServiceConfig {
  hmacSecret: string;
  rulesetVersion: string;
}

export interface ActionListRequest {
  residentId: string;
  program?: "SNAP" | "MEDICAID" | "TANF" | "CCDF" | "LIHEAP";
  status?: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "DISMISSED";
  limit?: number;
}

export interface ActionTransitionPrincipal {
  sub: string;
  role: "RESIDENT" | "CASE_COORDINATOR" | "ADMIN";
  residentIds: string[];
}

export interface ActionTransitionRequest {
  actionId: string;
  residentId: string;
  nextStatus: "IN_PROGRESS" | "COMPLETED" | "DISMISSED";
  idempotencyKey: string;
  reason?: string;
  principal?: ActionTransitionPrincipal;
}

export interface DeadlineEventRequest {
  residentId: string;
  obligationId: string;
  program: string;
  kind: "OVERDUE" | "72H_REMINDER" | "REDETERMINATION";
  dueAtIso: string;
  idempotencyDigest: string;
}

interface OrchestratorResult {
  status: string;
  action: ResidentAction;
  recommendation?: {
    recommendationId?: string;
    recommendation: string;
    rationale: string;
    rulesetVersion?: string;
    requiresHumanApproval?: boolean;
    priorityAssessment?: unknown;
  };
  auditEvents?: Array<Record<string, unknown>>;
  message?: string;
}

const ACTION_STATUS_MAP: Record<
  NonNullable<ActionListRequest["status"]>,
  ActionStatus[]
> = {
  PENDING: [
    "DETECTED",
    "PENDING_REVIEW",
    "RECOMMENDED",
    "APPROVED"
  ],
  IN_PROGRESS: ["IN_PROGRESS"],
  COMPLETED: ["COMPLETED"],
  DISMISSED: ["DISMISSED"]
};

const EVENT_CATEGORY_MAP: Record<
  DeadlineEventRequest["kind"],
  string
> = {
  OVERDUE: "DEADLINE",
  "72H_REMINDER": "DEADLINE",
  REDETERMINATION: "REDETERMINATION"
};

export class ActionEngineService {
  private readonly db: PrismaClient;
  private readonly orchestrator: ActionOrchestrator;
  private readonly config: ActionEngineServiceConfig;

  constructor(
    db: PrismaClient,
    orchestrator: ActionOrchestrator,
    config: ActionEngineServiceConfig
  ) {
    if (!config.hmacSecret || Buffer.byteLength(config.hmacSecret) < 32) {
      throw new Error(
        "Action engine HMAC secret must contain at least 32 bytes."
      );
    }

    if (!config.rulesetVersion?.trim()) {
      throw new Error("A ruleset version is required.");
    }

    this.db = db;
    this.orchestrator = orchestrator;
    this.config = config;
  }

  /**
   * Process a resident action through the intelligence orchestrator.
   */
  async process(
    action: ResidentAction,
    metadata: {
      eventId: string;
      idempotencyKey: string;
      correlationId: string;
      sourceSystem: string;
      occurredAt?: Date;
    }
  ): Promise<ActionEngineResult> {
    this.validateMetadata(metadata);

    const idempotencyDigest = this.digest(metadata.idempotencyKey);

    const existing = await this.db.actionProcessedEvent.findFirst({
      where: { idempotencyDigest }
    });

    if (existing) {
      return {
        status: "NO_ACTION",
        actionsCreated: 0,
        actionIds: [],
        message: "This event has already been processed."
      };
    }

    const result = this.orchestrator.process({
      action,
      actorReference: "BEAST_ACTION_ENGINE"
    }) as unknown as OrchestratorResult;

    if (!result?.action?.actionId) {
      throw new Error(
        "The action orchestrator did not return a valid action."
      );
    }

    const evaluatedAction = result.action;
    const recommendation = result.recommendation;

    try {
      await this.db.$transaction(async (tx) => {
        await tx.residentAction.create({
          data: {
            actionId: evaluatedAction.actionId,
            schemaVersion: evaluatedAction.schemaVersion,
            residentReference: evaluatedAction.residentReference,
            applicationReference:
              evaluatedAction.applicationReference ?? null,
            category: evaluatedAction.category,
            priority: evaluatedAction.priority,
            status: evaluatedAction.status,
            title: evaluatedAction.title,
            description: evaluatedAction.description,
            recommendedAction: evaluatedAction.recommendedAction,
            source: evaluatedAction.source as Prisma.InputJsonValue,
            deadline: evaluatedAction.deadline
              ? (evaluatedAction.deadline as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            requiresHumanReview: evaluatedAction.requiresHumanReview,
            assignedOperatorId:
              evaluatedAction.assignedOperatorId ?? null,
            createdAt: evaluatedAction.createdAt,
            updatedAt: evaluatedAction.updatedAt,
            completedAt: evaluatedAction.completedAt ?? null,
            dismissedAt: evaluatedAction.dismissedAt ?? null
          }
        });

        if (recommendation) {
          await tx.actionRecommendation.create({
            data: {
              recommendationId:
                recommendation.recommendationId ?? randomUUID(),
              actionId: evaluatedAction.actionId,
              recommendation: recommendation.recommendation,
              rationale: recommendation.rationale,
              rulesetVersion:
                recommendation.rulesetVersion ??
                this.config.rulesetVersion,
              requiresHumanApproval:
                recommendation.requiresHumanApproval ?? false,
              contextSnapshot: {
                priority: evaluatedAction.priority,
                category: evaluatedAction.category,
                status: evaluatedAction.status
              }
            }
          });
        }

        await tx.actionProcessedEvent.create({
          data: {
            eventId: metadata.eventId,
            idempotencyDigest,
            correlationId: metadata.correlationId,
            sourceSystem: metadata.sourceSystem,
            occurredAt: metadata.occurredAt ?? new Date(),
            persistedAt: new Date()
          }
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return {
          status: "NO_ACTION",
          actionsCreated: 0,
          actionIds: [],
          message: "A duplicate event was safely rejected."
        };
      }

      throw error;
    }

    return {
      status: "PROCESSED",
      actionsCreated: 1,
      actionIds: [evaluatedAction.actionId],
      message: "Action processed successfully."
    };
  }

  /**
   * Convert a deadline event into a resident action.
   */
  async ingestDeadlineEvent(
    event: DeadlineEventRequest
  ): Promise<ActionEngineResult> {
    if (!event.residentId || !event.obligationId) {
      throw new Error(
        "A resident ID and obligation ID are required."
      );
    }

    const dueAt = new Date(event.dueAtIso);

    if (Number.isNaN(dueAt.getTime())) {
      throw new Error("The deadline date is invalid.");
    }

    const now = new Date();
    const actionId = randomUUID();

    const action = {
      actionId,
      schemaVersion: "1.0.0",
      residentReference: event.residentId,
      applicationReference: event.obligationId,
      category: EVENT_CATEGORY_MAP[event.kind],
      priority: "NORMAL",
      status: "DETECTED",
      title: this.deadlineTitle(event.kind),
      description: this.deadlineDescription(event),
      recommendedAction: this.deadlineRecommendation(event.kind),
      deadline: {
        dueAt: dueAt.toISOString(),
        eventKind: event.kind
      },
      source: {
        sourceType: "DEADLINE_EVENT",
        sourceReference: event.obligationId,
        program: event.program
      },
      requiresHumanReview: true,
      createdAt: now,
      updatedAt: now
    } as unknown as ResidentAction;

    return this.process(action, {
      eventId: `deadline-${event.idempotencyDigest}`,
      idempotencyKey: event.idempotencyDigest,
      correlationId: randomUUID(),
      sourceSystem: "BEAST_DEADLINE_ENGINE",
      occurredAt: now
    });
  }

  /**
   * Retrieve resident actions with optional program and status filters.
   */
  async listPrioritizedActions(
    request: ActionListRequest
  ): Promise<unknown[]> {
    if (!request.residentId) {
      throw new Error("A resident ID is required.");
    }

    const statuses = request.status
      ? ACTION_STATUS_MAP[request.status]
      : undefined;

    const records = await this.db.residentAction.findMany({
      where: {
        residentReference: request.residentId,
        ...(statuses ? { status: { in: statuses } } : {}),
        ...(request.program
          ? {
              source: {
                path: ["program"],
                equals: request.program
              }
            }
          : {})
      },
      orderBy: [
        { createdAt: "desc" }
      ],
      take: Math.min(Math.max(request.limit ?? 50, 1), 100)
    });

    const priorityRank: Record<string, number> = {
      CRITICAL: 4,
      HIGH: 3,
      NORMAL: 2,
      LOW: 1
    };

    return records.sort((a, b) => {
      const priorityDifference =
        (priorityRank[String(b.priority)] ?? 0) -
        (priorityRank[String(a.priority)] ?? 0);

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  /**
   * Record a status transition using the authenticated principal.
   */
  async recordTransition(
    request: ActionTransitionRequest
  ): Promise<unknown> {
    const principal = request.principal;

    if (!principal) {
      throw new Error("An authenticated principal is required.");
    }

    if (
      !request.actionId ||
      !request.residentId ||
      !request.idempotencyKey ||
      request.idempotencyKey.length < 8
    ) {
      throw new Error("The transition request is invalid.");
    }

    if (principal.role === "CASE_COORDINATOR") {
      throw new Error(
        "This principal is not authorized to perform this transition."
      );
    }

    if (
      principal.role === "RESIDENT" &&
      !principal.residentIds.includes(request.residentId)
    ) {
      throw new Error("Resident ownership verification failed.");
    }

    if (
      request.nextStatus === "COMPLETED" &&
      principal.role !== "ADMIN"
    ) {
      throw new Error(
        "Only an authorized operator may complete this action."
      );
    }

    if (
      request.nextStatus === "DISMISSED" &&
      !request.reason?.trim()
    ) {
      throw new Error("A reason is required to dismiss an action.");
    }

    const record = await this.db.residentAction.findFirst({
      where: {
        actionId: request.actionId,
        residentReference: request.residentId
      }
    });

    if (!record) {
      throw new Error("The requested resident action was not found.");
    }

    const action = this.toResidentAction(record);

    const actorType =
      principal.role === "ADMIN" ? "OPERATOR" : "RESIDENT";

    const transition = this.orchestrator.transition(
      action,
      request.nextStatus as ActionStatus,
      actorType,
      principal.sub,
      request.reason
    );

    if (!transition.success) {
      throw new Error(
        transition.error ?? "The requested transition was rejected."
      );
    }

    const now = new Date();

    const updated = await this.db.residentAction.update({
      where: { actionId: request.actionId },
      data: {
        status: request.nextStatus,
        updatedAt: now,
        ...(request.nextStatus === "COMPLETED"
          ? { completedAt: now }
          : {}),
        ...(request.nextStatus === "DISMISSED"
          ? { dismissedAt: now }
          : {})
      }
    });

    return {
      success: true,
      action: updated,
      message: "Action status updated."
    };
  }

  /**
   * Verify the orchestrator's in-memory audit chain.
   */
  verifyAuditChain(): boolean {
    return this.orchestrator.verifyAuditChain();
  }

  private toResidentAction(record: {
    actionId: string;
    schemaVersion: string;
    residentReference: string;
    applicationReference: string | null;
    category: string;
    priority: string;
    status: string;
    title: string;
    description: string;
    recommendedAction: string;
    source: Prisma.JsonValue;
    deadline: Prisma.JsonValue | null;
    requiresHumanReview: boolean;
    assignedOperatorId: string | null;
    createdAt: Date;
    updatedAt: Date;
    completedAt: Date | null;
    dismissedAt: Date | null;
  }): ResidentAction {
    return {
      ...record,
      source: record.source,
      deadline: record.deadline ?? undefined
    } as unknown as ResidentAction;
  }

  private validateMetadata(metadata: {
    eventId: string;
    idempotencyKey: string;
    correlationId: string;
    sourceSystem: string;
  }): void {
    for (const [name, value] of Object.entries(metadata)) {
      if (typeof value !== "string" || !value.trim()) {
        throw new Error(`${name} is required.`);
      }
    }
  }

  private digest(value: string): string {
    return createHmac("sha256", this.config.hmacSecret)
      .update(value)
      .digest("hex");
  }

  private deadlineTitle(
    kind: DeadlineEventRequest["kind"]
  ): string {
    switch (kind) {
      case "OVERDUE":
        return "Benefits obligation is overdue";
      case "72H_REMINDER":
        return "Benefits deadline approaching";
      case "REDETERMINATION":
        return "Benefits redetermination requires attention";
    }
  }

  private deadlineDescription(
    event: DeadlineEventRequest
  ): string {
    return [
      `Program: ${event.program}`,
      `Obligation: ${event.obligationId}`,
      `Event: ${event.kind}`,
      `Due date: ${event.dueAtIso}`
    ].join(" | ");
  }

  private deadlineRecommendation(
    kind: DeadlineEventRequest["kind"]
  ): string {
    switch (kind) {
      case "OVERDUE":
        return "Review the overdue obligation and identify the next required resident or agency action.";
      case "72H_REMINDER":
        return "Review the upcoming deadline and notify the resident of any required action.";
      case "REDETERMINATION":
        return "Review redetermination requirements and identify any outstanding documentation.";
    }
  }
}
