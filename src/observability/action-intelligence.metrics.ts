/**
 * BEAST 3.0 — Action Intelligence Metrics
 *
 * File:
 * src/observability/action-intelligence.metrics.ts
 *
 * Purpose:
 * Defines framework-independent metrics for monitoring the action
 * intelligence processing pipeline.
 *
 * Security:
 * Never use resident identifiers, case references, names, or other
 * personally identifiable information as metric labels.
 */

export type ActionMetricOutcome =
  | "processed"
  | "no_action"
  | "duplicate"
  | "rejected"
  | "retry_pending"
  | "failed";

export type ActionMetricOperation =
  | "event_claim"
  | "event_processing"
  | "action_persistence"
  | "audit_persistence"
  | "route_request";

export interface ActionMetricLabels {
  operation: ActionMetricOperation;
  outcome: ActionMetricOutcome;
  eventType?: string;
  sourceSystem?: string;
}

export interface ActionMetricsSnapshot {
  counters: {
    eventsProcessed: number;
    eventsRejected: number;
    duplicateEvents: number;
    retryAttempts: number;
    processingFailures: number;
    actionsCreated: number;
  };
  durations: {
    processingCount: number;
    processingTotalMs: number;
    processingMaxMs: number;
  };
  capturedAt: string;
}

export interface ActionMetricsPort {
  increment(
    metric: string,
    value?: number,
    labels?: Record<string, string>
  ): void;

  observe(
    metric: string,
    value: number,
    labels?: Record<string, string>
  ): void;
}

export interface ActionMetricsOptions {
  exporter?: ActionMetricsPort;
  clock?: () => number;
}

export class ActionIntelligenceMetrics {
  private readonly exporter?: ActionMetricsPort;
  private readonly clock: () => number;

  private readonly counters = {
    eventsProcessed: 0,
    eventsRejected: 0,
    duplicateEvents: 0,
    retryAttempts: 0,
    processingFailures: 0,
    actionsCreated: 0,
  };

  private processingCount = 0;
  private processingTotalMs = 0;
  private processingMaxMs = 0;

  constructor(options: ActionMetricsOptions = {}) {
    this.exporter = options.exporter;
    this.clock = options.clock ?? Date.now;
  }

  recordEvent(
    outcome: ActionMetricOutcome,
    labels: Omit<ActionMetricLabels, "outcome">
  ): void {
    const safeLabels = this.sanitizeLabels(labels);

    switch (outcome) {
      case "processed":
      case "no_action":
        this.counters.eventsProcessed += 1;
        break;

      case "rejected":
        this.counters.eventsRejected += 1;
        break;

      case "duplicate":
        this.counters.duplicateEvents += 1;
        break;

      case "retry_pending":
        this.counters.retryAttempts += 1;
        break;

      case "failed":
        this.counters.processingFailures += 1;
        break;
    }

    this.exporter?.increment(
      "beast_action_events_total",
      1,
      { ...safeLabels, outcome }
    );
  }

  recordActionsCreated(count: number): void {
    this.requireNonNegativeInteger(count, "count");

    this.counters.actionsCreated += count;

    this.exporter?.increment(
      "beast_action_created_total",
      count
    );
  }

  recordRetryAttempt(
    operation: ActionMetricOperation,
    eventType?: string
  ): void {
    this.counters.retryAttempts += 1;

    const labels = this.sanitizeLabels({
      operation,
      eventType,
    });

    this.exporter?.increment(
      "beast_action_retry_attempts_total",
      1,
      labels
    );
  }

  recordProcessingDuration(
    durationMs: number,
    labels: Omit<ActionMetricLabels, "outcome">
  ): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      throw new Error("Processing duration must be a non-negative number.");
    }

    this.processingCount += 1;
    this.processingTotalMs += durationMs;
    this.processingMaxMs = Math.max(
      this.processingMaxMs,
      durationMs
    );

    this.exporter?.observe(
      "beast_action_processing_duration_ms",
      durationMs,
      this.sanitizeLabels(labels)
    );
  }

  startTimer(): () => number {
    const startedAt = this.clock();
    let stopped = false;

    return () => {
      if (stopped) {
        throw new Error("Action processing timer has already been stopped.");
      }

      stopped = true;

      const elapsed = Math.max(0, this.clock() - startedAt);

      this.recordProcessingDuration(elapsed, {
        operation: "event_processing",
      });

      return elapsed;
    };
  }

  snapshot(): ActionMetricsSnapshot {
    return {
      counters: { ...this.counters },
      durations: {
        processingCount: this.processingCount,
        processingTotalMs: this.processingTotalMs,
        processingMaxMs: this.processingMaxMs,
      },
      capturedAt: new Date(this.clock()).toISOString(),
    };
  }

  private sanitizeLabels(
    labels: Partial<ActionMetricLabels>
  ): Record<string, string> {
    const allowedEventTypes = new Set([
      "APPLICATION_SUBMITTED",
      "AGENCY_NOTICE_RECEIVED",
      "OBLIGATION_CREATED",
      "DEADLINE_APPROACHING",
      "REDETERMINATION_DUE",
    ]);

    const allowedSources = new Set([
      "fssa-auto-apply",
      "beast-action-engine",
      "beast-system",
    ]);

    const result: Record<string, string> = {};

    if (labels.operation) {
      result.operation = labels.operation;
    }

    if (
      labels.eventType &&
      allowedEventTypes.has(labels.eventType)
    ) {
      result.event_type = labels.eventType;
    }

    if (
      labels.sourceSystem &&
      allowedSources.has(labels.sourceSystem)
    ) {
      result.source_system = labels.sourceSystem;
    }

    return result;
  }

  private requireNonNegativeInteger(
    value: number,
    field: string
  ): void {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${field} must be a non-negative integer.`);
    }
  }
}
