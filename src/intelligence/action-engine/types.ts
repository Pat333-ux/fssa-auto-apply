
/**
 * BEAST 3.0 — FSSA Resident Action Intelligence Engine
 *
 * Defines the shared contracts for identifying, prioritizing,
 * recommending, and tracking resident benefit-related actions.
 *
 * Design principles:
 * - Privacy-first data handling
 * - Deterministic priority classification
 * - Auditable recommendations
 * - No autonomous eligibility determinations
 * - Human review for consequential decisions
 */

export type ActionPriority =
  | "CRITICAL"
  | "HIGH"
  | "NORMAL"
  | "LOW";

export type ActionStatus =
  | "DETECTED"
  | "PENDING_REVIEW"
  | "RECOMMENDED"
  | "APPROVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "DISMISSED"
  | "EXPIRED";

export type ActionCategory =
  | "APPLICATION"
  | "DOCUMENTATION"
  | "VERIFICATION"
  | "DEADLINE"
  | "REDETERMINATION"
  | "AGENCY_NOTICE"
  | "BENEFIT_RENEWAL"
  | "RESIDENT_SUPPORT"
  | "OTHER";

export type IntelligenceSourceType =
  | "AGENCY_NOTICE"
  | "APPLICATION_EVENT"
  | "DOCUMENT_EVENT"
  | "DEADLINE_EVENT"
  | "SYSTEM_RULE"
  | "AUTHORIZED_OPERATOR";

export interface IntelligenceSource {
  sourceId: string;
  sourceType: IntelligenceSourceType;
  sourceReference: string;
  receivedAt: string;
  contentHash?: string;
}

export interface ActionDeadline {
  dueAt: string;
  detectedAt: string;
  timezone: string;
  isConfirmed: boolean;
  confirmationSource?: string;
}

export interface ResidentAction {
  actionId: string;
  schemaVersion: "1.0.0";

  residentReference: string;
  applicationReference?: string;

  category: ActionCategory;
  priority: ActionPriority;
  status: ActionStatus;

  title: string;
  description: string;
  recommendedAction: string;

  deadline?: ActionDeadline;

  source: IntelligenceSource;

  requiresHumanReview: boolean;
  assignedOperatorId?: string;

  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  dismissedAt?: string;
}

export interface PriorityAssessment {
  priority: ActionPriority;
  reasonCodes: string[];
  explanation: string;
  assessedAt: string;
  requiresHumanReview: boolean;
}

export interface ActionRecommendation {
  recommendationId: string;
  actionId: string;

  recommendation: string;
  rationale: string;

  priorityAssessment: PriorityAssessment;

  generatedAt: string;
  rulesetVersion: string;

  requiresHumanApproval: boolean;
}

export interface ActionAuditEvent {
  eventId: string;
  actionId: string;

  eventType:
    | "ACTION_DETECTED"
    | "PRIORITY_ASSESSED"
    | "RECOMMENDATION_CREATED"
    | "HUMAN_REVIEW_REQUESTED"
    | "ACTION_APPROVED"
    | "ACTION_STARTED"
    | "ACTION_COMPLETED"
    | "ACTION_DISMISSED"
    | "ACTION_EXPIRED";

  previousStatus?: ActionStatus;
  newStatus?: ActionStatus;

  actorType: "SYSTEM" | "OPERATOR" | "RESIDENT";
  actorReference?: string;

  reason?: string;
  occurredAt: string;

  metadata?: Record<string, string | number | boolean | null>;
}

export interface ActionIntelligenceResult {
  success: boolean;
  action?: ResidentAction;
  recommendation?: ActionRecommendation;
  auditEvents: ActionAuditEvent[];
  errors: string[];
}
