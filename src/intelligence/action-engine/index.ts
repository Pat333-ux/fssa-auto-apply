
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

export * from "./types.js";

export {
  PriorityEngine
} from "./priority-engine.js";

export type {
  PriorityEngineConfig
} from "./priority-engine.js";

export {
  RecommendationEngine
} from "./recommendation-engine.js";

export type {
  RecommendationContext,
  RecommendationEngineConfig
} from "./recommendation-engine.js";

export {
  ActionValidator
} from "./action-validator.js";

export type {
  ValidationResult
} from "./action-validator.js";

export {
  ActionLifecycleManager
} from "./action-lifecycle.js";

export type {
  ActionTransitionRequest,
  ActionTransitionResult
} from "./action-lifecycle.js";

export {
  ActionAuditEngine
} from "./action-audit.js";

export type {
  AuditRecord,
  AuditVerificationResult,
  AuditEngineConfig
} from "./action-audit.js";

export {
  ActionOrchestrator
} from "./action-orchestrator.js";

export type {
  OrchestratorConfig,
  ProcessActionRequest
} from "./action-orchestrator.js";
