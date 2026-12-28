import { randomUUID } from "node:crypto";

import type {
  ActionAuditEvent,
  ActionStatus,
  ResidentAction,
} from "./types.js";

export interface ActionTransitionRequest {
  actionId: string;
  targetStatus: ActionStatus;
  actorType: "SYSTEM" | "OPERATOR" | "RESIDENT";
  actorReference?: string;
  reason?: string;
}

export interface ActionTransitionResult {
  success: boolean;
  action: ResidentAction;
  auditEvent?: ActionAuditEvent;
  error?: string;
}

const ALLOWED_TRANSITIONS: Record<ActionStatus, readonly ActionStatus[]> = {
  DETECTED: [
    "PENDING_REVIEW",
    "RECOMMENDED",
    "DISMISSED",
    "EXPIRED",
  ],
  PENDING_REVIEW: [
    "RECOMMENDED",
    "APPROVED",
    "DISMISSED",
    "EXPIRED",
  ],
  RECOMMENDED: [
    "PENDING_REVIEW",
    "APPROVED",
    "DISMISSED",
    "EXPIRED",
  ],
  APPROVED: [
    "IN_PROGRESS",
    "DISMISSED",
  ],
  IN_PROGRESS: [
    "COMPLETED",
    "DISMISSED",
    "EXPIRED",
  ],
  COMPLETED: [],
  DISMISSED: [],
  EXPIRED: [],
};

const AUDIT_EVENT_TYPES: Partial<
  Record<ActionStatus, ActionAuditEvent["eventType"]>
> = {
  PENDING_REVIEW: "HUMAN_REVIEW_REQUESTED",
  RECOMMENDED: "RECOMMENDATION_CREATED",
  APPROVED: "ACTION_APPROVED",
  IN_PROGRESS: "ACTION_STARTED",
  COMPLETED: "ACTION_COMPLETED",
  DISMISSED: "ACTION_DISMISSED",
  EXPIRED: "ACTION_EXPIRED",
};

export class ActionLifecycleManager {
  public getAllowedTransitions(status: ActionStatus): ActionStatus[] {
    return [...ALLOWED_TRANSITIONS[status]];
  }

  public transition(
    action: ResidentAction,
    request: ActionTransitionRequest,
    now: Date = new Date(),
  ): ActionTransitionResult {
    if (request.actionId !== action.actionId) {
      return {
        success: false,
        action,
        error: "Action identifier mismatch",
      };
    }

    if (action.status === request.targetStatus) {
      return {
        success: false,
        action,
        error: "The action is already in the requested status.",
      };
    }

    const allowedStatuses = ALLOWED_TRANSITIONS[action.status];

    if (!allowedStatuses.includes(request.targetStatus)) {
      return {
        success: false,
        action,
        error: `Transition from ${action.status} to ${request.targetStatus} is not permitted.`,
      };
    }

    if (
      request.targetStatus === "DISMISSED" &&
      !request.reason?.trim()
    ) {
      return {
        success: false,
        action,
        error: "A documented reason is required when dismissing an action.",
      };
    }

    if (
      request.targetStatus === "APPROVED" &&
      (request.actorType !== "OPERATOR" || !request.actorReference?.trim())
    ) {
      return {
        success: false,
        action,
        error: "Human operator approval is required before this action can be approved.",
      };
    }

    if (
      request.targetStatus === "IN_PROGRESS" &&
      action.status !== "APPROVED"
    ) {
      return {
        success: false,
        action,
        error: "An action must be approved before work can begin.",
      };
    }

    if (
      request.targetStatus === "COMPLETED" &&
      request.actorType === "RESIDENT"
    ) {
      return {
        success: false,
        action,
        error: "A resident cannot independently mark an action as completed.",
      };
    }

    const occurredAt = now.toISOString();
    const previousStatus = action.status;
    const nextStatus = request.targetStatus;

    const updatedAction: ResidentAction = {
      ...action,
      status: nextStatus,
      updatedAt: occurredAt,
      ...(nextStatus === "COMPLETED"
        ? { completedAt: occurredAt }
        : {}),
      ...(nextStatus === "DISMISSED"
        ? { dismissedAt: occurredAt }
        : {}),
    };

    const eventType = AUDIT_EVENT_TYPES[nextStatus];

    if (!eventType) {
      return {
        success: false,
        action,
        error: `No audit event is configured for status ${nextStatus}.`,
      };
    }

    const auditEvent: ActionAuditEvent = {
      eventId: randomUUID(),
      actionId: action.actionId,
      eventType,
      previousStatus,
      newStatus: nextStatus,
      actorType: request.actorType,
      actorReference: request.actorReference,
      reason: request.reason,
      occurredAt,
      metadata: {
        transition: `${previousStatus}->${nextStatus}`,
        requiresHumanReview: action.requiresHumanReview,
      },
    };

    return {
      success: true,
      action: updatedAction,
      auditEvent,
    };
  }
}
