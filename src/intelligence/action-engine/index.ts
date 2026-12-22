
/**
 * BEAST 3.0
 * Resident Action Intelligence Engine 2.0
 *
 * Central public interface.
 *
 * Exposes:
 * - Action contracts
 * - Priority assessment
 * - Recommendation generation
 * - Action validation
 * - Lifecycle management
 * - Audit integrity
 * - Workflow orchestration
 */

export * from "./types";

export {
  PriorityEngine
} from "./priority-engine";

export type {
  PriorityEngineConfig
} from "./priority-engine";

export {
  RecommendationEngine
} from "./recommendation-engine";

export type {
  RecommendationContext,
  RecommendationEngineConfig
} from "./recommendation-engine";

export {
  ActionValidator
} from "./action-validator";

export type {
  ValidationResult
} from "./action-validator";

export {
  ActionLifecycleManager
} from "./action-lifecycle";

export type {
  LifecycleTransition,
  LifecycleResult
} from "./action-lifecycle";

export {
  ActionAuditEngine
} from "./action-audit";

export type {
  AuditRecord,
  AuditVerificationResult,
  AuditEngineConfig
} from "./action-audit";

export {
  ActionOrchestrator
} from "./action-orchestrator";

export type {
  OrchestratorConfig,
  ProcessActionRequest
} from "./action-orchestrator";
