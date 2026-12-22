/**
 * BEAST 3.0 — Action Persistence Adapter
 *
 * File:
 * src/intelligence/action-engine/runtime/action-persistence.adapter.ts
 *
 * Purpose:
 * Defines a framework-independent persistence boundary for action-engine
 * results. A concrete adapter can implement this contract using Prisma,
 * PostgreSQL, or another durable storage provider.
 *
 * Important:
 * The persistence provider must enforce event idempotency with a database
 * uniqueness constraint and perform all writes in one transaction.
 */

export type PersistedActionStatus =
  | "DETECTED"
  | "RECOMMENDED"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "DISMISSED"
  | "EXPIRED";

export type PersistedActionPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT"
  | "CRITICAL";

export interface ActionPersistenceSource {
  system: string;
  eventId: string;
  eventType: string;
  eventVersion: string;
}

export interface ActionPersistenceRecord {
  actionId: string;
  residentReference: string;
  caseReference: string;
  category: string;
  priority: PersistedActionPriority;
  status: PersistedActionStatus;
  title: string;
  description: string;
  recommendedAction: string;
  source: ActionPersistenceSource;
  deadline?: string;
  requiresHumanReview: boolean;
}

export interface RecommendationPersistenceRecord {
  recommendationId: string;
  actionId: string;
  recommendationType: string;
  explanation: string;
  confidence?: number;
  rulesetVersion: string;
}

export interface LifecyclePersistenceRecord {
  transitionId: string;
  actionId: string;
  fromStatus: PersistedActionStatus | null;
  toStatus: PersistedActionStatus;
  reason: string;
  occurredAt: string;
  actorReference: string;
}

export interface ActionAuditPersistenceRecord {
  auditEventId: string;
  actionId: string;
  eventType: string;
  occurredAt: string;
  actorReference: string;
  reason: string;
  correlationId: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface ActionPersistenceCommand {
  eventId: string;
  idempotencyKey: string;
  correlationId: string;
  occurredAt: string;
  sourceSystem: string;
  actions: ActionPersistenceRecord[];
  recommendations: RecommendationPersistenceRecord[];
  lifecycleTransitions: LifecyclePersistenceRecord[];
  auditEvents: ActionAuditPersistenceRecord[];
}

export interface ActionPersistenceOutcome {
  status: "CREATED" | "DUPLICATE";
  eventId: string;
  actionIds: string[];
  persistedAt: string;
}

export interface ActionPersistencePort {
  /**
   * Implementations must:
   * 1. Enforce uniqueness for eventId and idempotencyKey.
   * 2. Write the event marker and all related records atomically.
   * 3. Return DUPLICATE when the event was already persisted.
   * 4. Roll back all writes if any operation fails.
   * 5. Avoid storing unnecessary resident-identifying information.
   *
   * A database uniqueness constraint is required for concurrency safety.
   */
  persistAtomically(
    command: ActionPersistenceCommand
  ): Promise<ActionPersistenceOutcome>;
}

export class ActionPersistenceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionPersistenceValidationError";
  }
}

export class ActionPersistenceAdapter {
  constructor(private readonly persistence: ActionPersistencePort) {}

  async persist(
    command: ActionPersistenceCommand
  ): Promise<ActionPersistenceOutcome> {
    this.validate(command);

    // Do not swallow persistence errors. The caller must be able to
    // distinguish a failed write from a successfully persisted event.
    const outcome = await this.persistence.persistAtomically(command);

    if (outcome.eventId !== command.eventId) {
      throw new Error(
        "Persistence provider returned an outcome for a different event."
      );
    }

    return outcome;
  }

  private validate(command: ActionPersistenceCommand): void {
    this.requireText(command.eventId, "eventId");
    this.requireText(command.idempotencyKey, "idempotencyKey");
    this.requireText(command.correlationId, "correlationId");
    this.requireText(command.sourceSystem, "sourceSystem");
    this.requireDate(command.occurredAt, "occurredAt");

    if (!Array.isArray(command.actions)) {
      throw new ActionPersistenceValidationError(
        "actions must be an array."
      );
    }

    if (!Array.isArray(command.recommendations)) {
      throw new ActionPersistenceValidationError(
        "recommendations must be an array."
      );
    }

    if (!Array.isArray(command.lifecycleTransitions)) {
      throw new ActionPersistenceValidationError(
        "lifecycleTransitions must be an array."
      );
    }

    if (!Array.isArray(command.auditEvents)) {
      throw new ActionPersistenceValidationError(
        "auditEvents must be an array."
      );
    }

    const actionIds = new Set<string>();

    for (const action of command.actions) {
      this.requireText(action.actionId, "action.actionId");
      this.requireText(
        action.residentReference,
        "action.residentReference"
      );
      this.requireText(action.caseReference, "action.caseReference");
      this.requireText(action.category, "action.category");
      this.requireText(action.title, "action.title");
      this.requireText(action.description, "action.description");
      this.requireText(
        action.recommendedAction,
        "action.recommendedAction"
      );

      this.requireText(action.source.system, "action.source.system");
      this.requireText(action.source.eventId, "action.source.eventId");
      this.requireText(action.source.eventType, "action.source.eventType");
      this.requireText(
        action.source.eventVersion,
        "action.source.eventVersion"
      );

      if (action.source.eventId !== command.eventId) {
        throw new ActionPersistenceValidationError(
          "Action source eventId must match the command eventId."
        );
      }

      if (action.deadline !== undefined) {
        this.requireDate(action.deadline, "action.deadline");
      }

      if (actionIds.has(action.actionId)) {
        throw new ActionPersistenceValidationError(
          `Duplicate actionId: ${action.actionId}`
        );
      }

      actionIds.add(action.actionId);
    }

    const recommendationIds = new Set<string>();

    for (const recommendation of command.recommendations) {
      this.requireText(
        recommendation.recommendationId,
        "recommendation.recommendationId"
      );
      this.requireText(recommendation.actionId, "recommendation.actionId");
      this.requireText(
        recommendation.recommendationType,
        "recommendation.recommendationType"
      );
      this.requireText(recommendation.explanation, "recommendation.explanation");
      this.requireText(
        recommendation.rulesetVersion,
        "recommendation.rulesetVersion"
      );

      if (!actionIds.has(recommendation.actionId)) {
        throw new ActionPersistenceValidationError(
          "Recommendation references an action outside this command."
        );
      }

      if (
        recommendation.confidence !== undefined &&
        (!Number.isFinite(recommendation.confidence) ||
          recommendation.confidence < 0 ||
          recommendation.confidence > 1)
      ) {
        throw new ActionPersistenceValidationError(
          "Recommendation confidence must be between 0 and 1."
        );
      }

      if (recommendationIds.has(recommendation.recommendationId)) {
        throw new ActionPersistenceValidationError(
          `Duplicate recommendationId: ${recommendation.recommendationId}`
        );
      }

      recommendationIds.add(recommendation.recommendationId);
    }

    const transitionIds = new Set<string>();

    for (const transition of command.lifecycleTransitions) {
      this.requireText(transition.transitionId, "transition.transitionId");
      this.requireText(transition.actionId, "transition.actionId");
      this.requireText(transition.toStatus, "transition.toStatus");
      this.requireText(transition.reason, "transition.reason");
      this.requireText(transition.actorReference, "transition.actorReference");
      this.requireDate(transition.occurredAt, "transition.occurredAt");

      if (!actionIds.has(transition.actionId)) {
        throw new ActionPersistenceValidationError(
          "Lifecycle transition references an action outside this command."
        );
      }

      if (transitionIds.has(transition.transitionId)) {
        throw new ActionPersistenceValidationError(
          `Duplicate transitionId: ${transition.transitionId}`
        );
      }

      transitionIds.add(transition.transitionId);
    }

    const auditEventIds = new Set<string>();

    for (const auditEvent of command.auditEvents) {
      this.requireText(auditEvent.auditEventId, "auditEvent.auditEventId");
      this.requireText(auditEvent.actionId, "auditEvent.actionId");
      this.requireText(auditEvent.eventType, "auditEvent.eventType");
      this.requireText(auditEvent.actorReference, "auditEvent.actorReference");
      this.requireText(auditEvent.reason, "auditEvent.reason");
      this.requireText(auditEvent.correlationId, "auditEvent.correlationId");
      this.requireDate(auditEvent.occurredAt, "auditEvent.occurredAt");

      if (!actionIds.has(auditEvent.actionId)) {
        throw new ActionPersistenceValidationError(
          "Audit event references an action outside this command."
        );
      }

      if (auditEventIds.has(auditEvent.auditEventId)) {
        throw new ActionPersistenceValidationError(
          `Duplicate auditEventId: ${auditEvent.auditEventId}`
        );
      }

      auditEventIds.add(auditEvent.auditEventId);
    }
  }

  private requireText(value: string, field: string): void {
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new ActionPersistenceValidationError(
        `${field} must be a non-empty string.`
      );
    }
  }

  private requireDate(value: string, field: string): void {
    if (
      typeof value !== "string" ||
      value.trim().length === 0 ||
      Number.isNaN(Date.parse(value))
    ) {
      throw new ActionPersistenceValidationError(
        `${field} must be a valid date string.`
      );
    }
  }
}
