
import {
  ActionCategory,
  ActionPriority,
  PriorityAssessment,
  ResidentAction
} from "./types.js";

export interface PriorityEngineConfig {
  criticalDeadlineHours: number;
  highDeadlineHours: number;
  normalDeadlineHours: number;
  rulesetVersion: string;
}

const DEFAULT_CONFIG: PriorityEngineConfig = {
  criticalDeadlineHours: 24,
  highDeadlineHours: 72,
  normalDeadlineHours: 168,
  rulesetVersion: "2.0.0"
};

export class PriorityEngine {
  private readonly config: PriorityEngineConfig;

  constructor(config: Partial<PriorityEngineConfig> = {}) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    this.validateConfig();
  }

  assess(
    action: ResidentAction,
    now: Date = new Date()
  ): PriorityAssessment {
    const reasonCodes: string[] = [];

    let priority: ActionPriority = "LOW";

    const hoursRemaining = action.deadline
      ? (
          new Date(action.deadline.dueAt).getTime() -
          now.getTime()
        ) / 3_600_000
      : null;

    if (
      action.deadline &&
      !Number.isFinite(
        new Date(action.deadline.dueAt).getTime()
      )
    ) {
      throw new Error("Invalid action deadline");
    }

    if (
      action.deadline &&
      action.deadline.isConfirmed &&
      hoursRemaining !== null &&
      hoursRemaining <= this.config.criticalDeadlineHours
    ) {
      priority = "CRITICAL";
      reasonCodes.push("CONFIRMED_DEADLINE_WITHIN_24_HOURS");
    } else if (
      action.deadline &&
      hoursRemaining !== null &&
      hoursRemaining <= this.config.highDeadlineHours
    ) {
      priority = "HIGH";
      reasonCodes.push("DEADLINE_WITHIN_72_HOURS");
    } else if (
      action.deadline &&
      hoursRemaining !== null &&
      hoursRemaining <= this.config.normalDeadlineHours
    ) {
      priority = "NORMAL";
      reasonCodes.push("DEADLINE_WITHIN_7_DAYS");
    }

    if (
      action.category === "REDETERMINATION" &&
      priority === "LOW"
    ) {
      priority = "NORMAL";
      reasonCodes.push("REDETERMINATION_REQUIRES_ATTENTION");
    }

    if (
      action.category === "AGENCY_NOTICE" &&
      priority === "LOW"
    ) {
      priority = "NORMAL";
      reasonCodes.push("AGENCY_NOTICE_REQUIRES_REVIEW");
    }

    if (
      action.category === "DOCUMENTATION" &&
      priority === "LOW"
    ) {
      reasonCodes.push("DOCUMENTATION_ACTION_IDENTIFIED");
    }

    if (reasonCodes.length === 0) {
      reasonCodes.push("STANDARD_RESIDENT_ACTION");
    }

    return {
      priority,
      reasonCodes,
      explanation: this.buildExplanation(
        priority,
        reasonCodes
      ),
      assessedAt: now.toISOString(),
      requiresHumanReview:
        priority === "CRITICAL" ||
        priority === "HIGH"
    };
  }

  private buildExplanation(
    priority: ActionPriority,
    reasons: string[]
  ): string {
    return (
      `Action classified as ${priority}. ` +
      `Assessment reasons: ${reasons.join(", ")}.`
    );
  }

  private validateConfig(): void {
    const values = [
      this.config.criticalDeadlineHours,
      this.config.highDeadlineHours,
      this.config.normalDeadlineHours
    ];

    if (
      values.some(
        value => !Number.isFinite(value) || value <= 0
      )
    ) {
      throw new Error(
        "Priority thresholds must be positive finite numbers"
      );
    }

    if (
      !(
        this.config.criticalDeadlineHours <
        this.config.highDeadlineHours &&
        this.config.highDeadlineHours <
        this.config.normalDeadlineHours
      )
    ) {
      throw new Error(
        "Priority thresholds must increase in severity order"
      );
    }
  }
}
