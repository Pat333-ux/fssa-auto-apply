
import {
  ActionCategory,
  ActionPriority,
  ActionStatus,
  ResidentAction
} from "./types.js";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const VALID_CATEGORIES: ActionCategory[] = [
  "APPLICATION",
  "DOCUMENTATION",
  "VERIFICATION",
  "DEADLINE",
  "REDETERMINATION",
  "AGENCY_NOTICE",
  "BENEFIT_RENEWAL",
  "RESIDENT_SUPPORT",
  "OTHER"
];

const VALID_PRIORITIES: ActionPriority[] = [
  "CRITICAL",
  "HIGH",
  "NORMAL",
  "LOW"
];

const VALID_STATUSES: ActionStatus[] = [
  "DETECTED",
  "PENDING_REVIEW",
  "RECOMMENDED",
  "APPROVED",
  "IN_PROGRESS",
  "COMPLETED",
  "DISMISSED",
  "EXPIRED"
];

export class ActionValidator {
  validate(action: ResidentAction): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!action || typeof action !== "object") {
      return {
        valid: false,
        errors: ["Action must be an object"],
        warnings
      };
    }

    this.validateRequiredString(
      action.actionId,
      "actionId",
      errors
    );

    this.validateRequiredString(
      action.residentReference,
      "residentReference",
      errors
    );

    this.validateRequiredString(
      action.title,
      "title",
      errors
    );

    this.validateRequiredString(
      action.description,
      "description",
      errors
    );

    this.validateRequiredString(
      action.recommendedAction,
      "recommendedAction",
      errors
    );

    if (action.schemaVersion !== "1.0.0") {
      errors.push("Unsupported schema version");
    }

    if (!VALID_CATEGORIES.includes(action.category)) {
      errors.push("Invalid action category");
    }

    if (!VALID_PRIORITIES.includes(action.priority)) {
      errors.push("Invalid action priority");
    }

    if (!VALID_STATUSES.includes(action.status)) {
      errors.push("Invalid action status");
    }

    if (
      !action.source ||
      typeof action.source !== "object"
    ) {
      errors.push("Action source is required");
    } else {
      this.validateRequiredString(
        action.source.sourceId,
        "source.sourceId",
        errors
      );

      this.validateRequiredString(
        action.source.sourceReference,
        "source.sourceReference",
        errors
      );

      this.validateTimestamp(
        action.source.receivedAt,
        "source.receivedAt",
        errors
      );
    }

    this.validateTimestamp(
      action.createdAt,
      "createdAt",
      errors
    );

    this.validateTimestamp(
      action.updatedAt,
      "updatedAt",
      errors
    );

    if (action.deadline) {
      this.validateTimestamp(
        action.deadline.dueAt,
        "deadline.dueAt",
        errors
      );

      this.validateTimestamp(
        action.deadline.detectedAt,
        "deadline.detectedAt",
        errors
      );

      if (!action.deadline.timezone) {
        errors.push("Deadline timezone is required");
      }

      if (!action.deadline.isConfirmed) {
        warnings.push(
          "Deadline is unconfirmed and requires verification"
        );
      }
    }

    if (
      action.status === "COMPLETED" &&
      !action.completedAt
    ) {
      errors.push(
        "Completed actions require completedAt"
      );
    }

    if (
      action.status === "DISMISSED" &&
      !action.dismissedAt
    ) {
      errors.push(
        "Dismissed actions require dismissedAt"
      );
    }

    if (
      action.requiresHumanReview &&
      !action.assignedOperatorId &&
      action.status === "APPROVED"
    ) {
      warnings.push(
        "Approved action has no assigned operator reference"
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  private validateRequiredString(
    value: unknown,
    field: string,
    errors: string[]
  ): void {
    if (
      typeof value !== "string" ||
      value.trim().length === 0
    ) {
      errors.push(`${field} is required`);
    }
  }

  private validateTimestamp(
    value: unknown,
    field: string,
    errors: string[]
  ): void {
    if (
      typeof value !== "string" ||
      !Number.isFinite(Date.parse(value))
    ) {
      errors.push(`${field} must be a valid timestamp`);
    }
  }
}
