
import {
  ActionCategory,
  ActionRecommendation,
  PriorityAssessment,
  ResidentAction
} from "./types.js";

export interface RecommendationContext {
  residentReference: string;
  applicationReference?: string;
  availableSupportServices?: string[];
}

export interface RecommendationEngineConfig {
  rulesetVersion: string;
  requireApprovalForCritical: boolean;
  requireApprovalForHigh: boolean;
}

const DEFAULT_CONFIG: RecommendationEngineConfig = {
  rulesetVersion: "2.0.0",
  requireApprovalForCritical: true,
  requireApprovalForHigh: true
};

export class RecommendationEngine {
  private readonly config: RecommendationEngineConfig;

  constructor(
    config: Partial<RecommendationEngineConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  generate(
    action: ResidentAction,
    assessment: PriorityAssessment,
    context: RecommendationContext,
    now: Date = new Date()
  ): ActionRecommendation {
    if (
      action.residentReference !== context.residentReference
    ) {
      throw new Error(
        "Resident reference does not match action"
      );
    }

    const recommendation = this.buildRecommendation(action);

    const rationale = this.buildRationale(
      action,
      assessment
    );

    const requiresHumanApproval =
      (
        assessment.priority === "CRITICAL" &&
        this.config.requireApprovalForCritical
      ) ||
      (
        assessment.priority === "HIGH" &&
        this.config.requireApprovalForHigh
      );

    return {
      recommendationId: crypto.randomUUID(),
      actionId: action.actionId,
      recommendation,
      rationale,
      priorityAssessment: assessment,
      generatedAt: now.toISOString(),
      rulesetVersion: this.config.rulesetVersion,
      requiresHumanApproval
    };
  }

  private buildRecommendation(
    action: ResidentAction
  ): string {
    const recommendations: Record<ActionCategory, string> = {
      APPLICATION:
        "Review the application status and identify any outstanding submission requirements.",

      DOCUMENTATION:
        "Review the requested documentation and prepare the applicable supporting records.",

      VERIFICATION:
        "Review the verification request and confirm which information or documents remain outstanding.",

      DEADLINE:
        "Review the stated deadline and identify the required action before the deadline expires.",

      REDETERMINATION:
        "Review the redetermination notice and verify the renewal requirements and submission date.",

      AGENCY_NOTICE:
        "Review the agency notice and identify any required response or follow-up.",

      BENEFIT_RENEWAL:
        "Review the renewal requirements and confirm the applicable renewal process.",

      RESIDENT_SUPPORT:
        "Review available resident-support services and identify appropriate assistance.",

      OTHER:
        "Review this action and determine the appropriate next step."
    };

    return recommendations[action.category];
  }

  private buildRationale(
    action: ResidentAction,
    assessment: PriorityAssessment
  ): string {
    const deadlineText = action.deadline
      ? `Recorded deadline: ${action.deadline.dueAt}. `
      : "";

    return [
      `Priority: ${assessment.priority}.`,
      deadlineText,
      `Assessment: ${assessment.explanation}`,
      `Reason codes: ${assessment.reasonCodes.join(", ")}.`
    ].join(" ");
  }
}
