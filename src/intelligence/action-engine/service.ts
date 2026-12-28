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

const STATUS_FILTER: Record<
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

const PRIORITY_RANK: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1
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
    if (
      !config.hmacSecret ||
      Buffer.byteLength(config.hmacSecret) < 32
    ) {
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
   * Process and persist an evaluated resident action.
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

    const idempotencyDigest = this.digest(
      metadata.idempotencyKey
    );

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

    const orchestration = this.orchestrator.process({
      action,
      actorReference: "BEAST_ACTION_ENGINE"
    });

    if (!orchestration.success || !orchestration.action) {
      return {
        status: "REJECTED",
        actionsCreated: 0,
        actionIds: [],
        message:
          orchestration.errors?.join("; ") ??
          "Action orchestration failed."
      };
    }

    const evaluatedAction = orchestration.action;
    const recommendation = orchestration.recommendation;

    try {
      await this.db.$transaction(async (tx) => {
        await tx.residentAction.create({
          data: {
            actionId: evaluatedAction.actionId,
            schemaVersion: evaluatedAction.schemaVersion,
            residentReference: evaluatedAction.residentReference,
            caseRef:
              (evaluatedAction as unknown as {
                caseReference?: string;
              }).caseReference ?? null,
            category: evaluatedAction.category,
            priority: evaluatedAction.priority,
            status: evaluatedAction.status,
            title: evaluatedAction.title,
            description: evaluatedAction.description,
            recommendedAction: evaluatedAction.recommendedAction,
            source:
              evaluatedAction.source as unknown as Prisma.InputJsonValue,
            deadline: evaluatedAction.deadline
              ? evaluatedAction.deadline as unknown as Prisma.InputJsonValue
              : Prisma.JsonNull,
            requiresHumanReview:
              evaluatedAction.requiresHumanReview,
            createdAt: evaluatedAction.createdAt,
            updatedAt: evaluatedAction.updatedAt,
            completedAt:
              evaluatedAction.completedAt ?? null,
            dismissedAt:
              evaluatedAction.dismissedAt ?? null
          }
        });

        if (recommendation) {
          await tx.actionRecommendation.create({
            data: {
              recommendationId: randomUUID(),
              actionId: evaluatedAction.actionId,
              recommendation: recommendation.recommendation,
              rationale: recommendation.rationale,
              rulesetVersion: this.config.rulesetVersion,
              requiresHumanApproval:
                recommendation.requiresHumanApproval,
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
          message: "Duplicate event rejected."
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
   * Convert a deadline event into an action.
   */
  async ingestDeadlineEvent(
    event: DeadlineEventRequest
  ): Promise<ActionEngineResult> {
    if (!event.residentId || !event.obligationId) {
      throw new Error(
        "Resident ID and obligation ID are required."
      );
    }

    if (!event.idempotencyDigest) {
      throw new Error("An idempotency digest is required.");
    }

    const dueAt = new Date(event.dueAtIso);

    if (Number.isNaN(dueAt.getTime())) {
      throw new Error("The deadline date is invalid.");
    }

    const now = new Date();

    const category =
      event.kind === "REDETERMINATION"
        ? "REDETERMINATION"
        : "DEADLINE";

    const title =
      event.kind === "OVERDUE"
        ? "Benefits obligation is overdue"
        : event.kind === "72H_REMINDER"
          ? "Benefits deadline approaching"
          : "Benefits redetermination requires attention";

    const recommendedAction =
      event.kind === "OVERDUE"
        ? "Review the overdue obligation and identify the next required action."
        : event.kind === "72H_REMINDER"
          ? "Review the upcoming deadline and notify the resident of required action."
          : "Review redetermination requirements and identify outstanding documentation.";

    const action = {
      actionId: randomUUID(),
      schemaVersion: "1.0.0",
      residentReference: event.residentId,
      caseReference: event.obligationId,
      category,
      priority: "NORMAL",
      status: "DETECTED",
      title,
      description: [
        `Program: ${event.program}`,
        `Obligation: ${event.obligationId}`,
        `Event: ${event.kind}`,
        `Due date: ${dueAt.toISOString()}`
      ].join(" | "),
      recommendedAction,
      source: {
        sourceType: "DEADLINE_EVENT",
        sourceReference: event.obligationId,
        program: event.program
      },
      deadline: {
        dueAt: dueAt.toISOString(),
        eventKind: event.kind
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
   * Retrieve actions for a resident and sort by priority.
   */
  async listPrioritizedActions(
    request: ActionListRequest
  ): Promise<unknown[]> {
    if (!request.residentId) {
      throw new Error("A resident ID is required.");
    }

    const statuses = request.status
      ? STATUS_FILTER[request.status]
      : undefined;

    const records = await this.db.residentAction.findMany({
      where: {
        residentReference: request.residentId,
        ...(statuses
          ? { status: { in: statuses } }
          : {}),
        ...(request.program
          ? {
              source: {
                path: ["program"],
                equals: request.program
              }
            }
          : {})
      },
      orderBy: {
        createdAt: "desc"
      },
      take: Math.min(
        Math.max(request.limit ?? 50, 1),
        100
      )
    });

    return records.sort((a, b) => {
      const priorityDifference =
        (PRIORITY_RANK[String(b.priority)] ?? 0) -
        (PRIORITY_RANK[String(a.priority)] ?? 0);

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  /**
   * Apply an authorized lifecycle transition.
   */
  async recordTransition(
    request: ActionTransitionRequest
  ): Promise<unknown> {
    const principal = request.principal;

    if (!principal) {
      throw new Error(
        "An authenticated principal is required."
      );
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
        "This principal is not authorized for this transition."
      );
    }

    if (
      principal.role === "RESIDENT" &&
      !principal.residentIds.includes(request.residentId)
    ) {
      throw new Error(
        "Resident ownership verification failed."
      );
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
      throw new Error(
        "A reason is required to dismiss an action."
      );
    }

    const record = await this.db.residentAction.findFirst({
      where: {
        actionId: request.actionId,
        residentReference: request.residentId
      }
    });

    if (!record) {
      throw new Error("Resident action not found.");
    }

    const action = {
      ...record,
      source: record.source,
      deadline: record.deadline ?? undefined
    } as unknown as ResidentAction;

    const actorType =
      principal.role === "ADMIN"
        ? "OPERATOR"
        : "RESIDENT";

    const transition = this.orchestrator.transition(
      action,
      request.nextStatus as ActionStatus,
      actorType,
      principal.sub,
      request.reason
    );

    if (!transition.success) {
      throw new Error(
        transition.error ?? "Action transition rejected."
      );
    }

    const now = new Date();

    const updated = await this.db.residentAction.update({
      where: {
        actionId: request.actionId
      },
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
   * Verify the orchestrator's audit chain.
   */
  verifyAuditChain(): ReturnType<ActionOrchestrator["verifyAuditChain"]> {
    return this.orchestrator.verifyAuditChain();
  }

  private validateMetadata(metadata: {
    eventId: string;
    idempotencyKey: string;
    correlationId: string;
    sourceSystem: string;
  }): void {
    for (const [key, value] of Object.entries(metadata)) {
      if (typeof value !== "string" || !value.trim()) {
        throw new Error(`${key} is required.`);
      }
    }
  }

  private digest(value: string): string {
    return createHmac("sha256", this.config.hmacSecret)
      .update(value)
      .digest("hex");
  }
}
