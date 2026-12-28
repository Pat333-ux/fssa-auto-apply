
import {
  ActionAuditEvent,
  ActionIntelligenceResult,
  ResidentAction
} from "./types.js";

import { ActionValidator } from "./action-validator.js";
import { PriorityEngine } from "./priority-engine.js";
import {
  RecommendationEngine
} from "./recommendation-engine.js";
import {
  ActionLifecycleManager
} from "./action-lifecycle.js";
import {
  ActionAuditEngine
} from "./action-audit.js";

import type {
  AuditEngineConfig
} from "./action-audit.js";

export interface OrchestratorConfig {
  audit: AuditEngineConfig;
  rulesetVersion: string;
}

export interface ProcessActionRequest {
  action: ResidentAction;
  actorReference?: string;
}

export class ActionOrchestrator {
  private readonly validator: ActionValidator;
  private readonly priorityEngine: PriorityEngine;
  private readonly recommendationEngine: RecommendationEngine;
  private readonly lifecycleManager: ActionLifecycleManager;
  private readonly auditEngine: ActionAuditEngine;

  constructor(config: OrchestratorConfig) {
    this.validator = new ActionValidator();

    this.priorityEngine = new PriorityEngine();

    this.recommendationEngine = new RecommendationEngine({
      rulesetVersion: config.rulesetVersion
    });

    this.lifecycleManager = new ActionLifecycleManager();

    this.auditEngine = new ActionAuditEngine(config.audit);
  }

  process(
    request: ProcessActionRequest,
    now: Date = new Date()
  ): ActionIntelligenceResult {
    const auditEvents: ActionAuditEvent[] = [];

    try {
      const validation = this.validator.validate(
        request.action
      );

      if (!validation.valid) {
        return {
          success: false,
          auditEvents,
          errors: validation.errors
        };
      }

      const assessment = this.priorityEngine.assess(
        request.action,
        now
      );

      const action: ResidentAction = {
        ...request.action,
        priority: assessment.priority,
        requiresHumanReview:
          assessment.requiresHumanReview,
        updatedAt: now.toISOString()
      };

      const recommendation =
        this.recommendationEngine.generate(
          action,
          assessment,
          {
            residentReference: action.residentReference,
            applicationReference: action.applicationReference
          },
          now
        );

      const detectedEvent: ActionAuditEvent = {
        eventId: crypto.randomUUID(),
        actionId: action.actionId,
        eventType: "ACTION_DETECTED",
        newStatus: action.status,
        actorType: "SYSTEM",
        actorReference: request.actorReference,
        reason: "Resident action passed validation and intelligence assessment",
        occurredAt: now.toISOString()
      };

      const priorityEvent: ActionAuditEvent = {
        eventId: crypto.randomUUID(),
        actionId: action.actionId,
        eventType: "PRIORITY_ASSESSED",
        actorType: "SYSTEM",
        reason: assessment.explanation,
        occurredAt: now.toISOString(),
        metadata: {
          priority: assessment.priority,
          rulesetVersion: this.priorityEngine
            ? "2.0.0"
            : "unknown"
        }
      };

      const recommendationEvent: ActionAuditEvent = {
        eventId: crypto.randomUUID(),
        actionId: action.actionId,
        eventType: "RECOMMENDATION_CREATED",
        actorType: "SYSTEM",
        reason: recommendation.rationale,
        occurredAt: now.toISOString()
      };

      for (const event of [
        detectedEvent,
        priorityEvent,
        recommendationEvent
      ]) {
        this.auditEngine.record(event, now);
        auditEvents.push(event);
      }

      return {
        success: true,
        action,
        recommendation,
        auditEvents,
        errors: []
      };
    } catch (error) {
      return {
        success: false,
        auditEvents,
        errors: [
          error instanceof Error
            ? error.message
            : "Unknown orchestration failure"
        ]
      };
    }
  }

  transition(
    action: ResidentAction,
    targetStatus: ResidentAction["status"],
    actorType: "SYSTEM" | "OPERATOR" | "RESIDENT",
    actorReference?: string,
    reason?: string,
    now: Date = new Date()
  ) {
    const result = this.lifecycleManager.transition(
      action,
      {
        actionId: action.actionId,
        targetStatus,
        actorType,
        actorReference,
        reason
      },
      now
    );

    if (!result.success || !result.auditEvent) {
      return result;
    }

    try {
      this.auditEngine.record(
        result.auditEvent,
        now
      );

      return result;
    } catch (error) {
      return {
        success: false,
        action,
        error:
          error instanceof Error
            ? error.message
            : "Audit recording failed"
      };
    }
  }

  verifyAuditChain() {
    return this.auditEngine.verify();
  }

  getAuditHistory(actionId: string) {
    return this.auditEngine.getByAction(actionId);
  }
}
