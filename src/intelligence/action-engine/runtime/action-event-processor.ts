
mkdir -p src/intelligence/action-engine/runtime

cat > src/intelligence/action-engine/runtime/action-event-processor.ts <<'EOF'
export interface ActionEventEnvelope {
  eventId: string;
  idempotencyKey: string;
  correlationId: string;
  eventType: string;
  eventVersion: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface ActionEventClaim {
  eventId: string;
  idempotencyKey: string;
  leaseToken: string;
  attempt: number;
}

export type ActionEventClaimResult =
  | { status: "CLAIMED"; claim: ActionEventClaim }
  | { status: "DUPLICATE" };

export interface ActionEventRepositoryPort {
  claim(event: ActionEventEnvelope): Promise<ActionEventClaimResult>;

  complete(
    claim: ActionEventClaim,
    result: ActionEventRuntimeResult
  ): Promise<void>;

  scheduleRetry(
    claim: ActionEventClaim,
    error: string,
    retryAt: string
  ): Promise<void>;

  fail(claim: ActionEventClaim, error: string): Promise<void>;
}

export interface ActionEventRuntimeResult {
  status: "PROCESSED";
  actionIds: string[];
}

export interface ActionEventRuntimePort {
  handle(event: ActionEventEnvelope): Promise<ActionEventRuntimeResult>;
}

export interface ActionEventProcessorOptions {
  runtime: ActionEventRuntimePort;
  repository: ActionEventRepositoryPort;
  clock?: () => number;
  maxAttempts?: number;
  retryDelayMs?: number;
}

export type ActionEventProcessResult =
  | {
      status: "PROCESSED";
      eventId: string;
      actionIds: string[];
    }
  | {
      status: "DUPLICATE";
      eventId: string;
      actionIds: string[];
    }
  | {
      status: "RETRY_SCHEDULED";
      eventId: string;
      retryAt: string;
    }
  | {
      status: "FAILED";
      eventId: string;
    };

export class ActionEventProcessor {
  private readonly runtime: ActionEventRuntimePort;
  private readonly repository: ActionEventRepositoryPort;
  private readonly clock: () => number;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;

  constructor(options: ActionEventProcessorOptions) {
    this.runtime = options.runtime;
    this.repository = options.repository;
    this.clock = options.clock ?? Date.now;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.retryDelayMs = options.retryDelayMs ?? 30_000;

    if (
      !Number.isInteger(this.maxAttempts) ||
      this.maxAttempts < 1
    ) {
      throw new Error("maxAttempts must be a positive integer.");
    }

    if (
      !Number.isFinite(this.retryDelayMs) ||
      this.retryDelayMs < 0
    ) {
      throw new Error("retryDelayMs must be a non-negative number.");
    }
  }

  async process(
    event: ActionEventEnvelope
  ): Promise<ActionEventProcessResult> {
    this.validate(event);

    const claimResult = await this.repository.claim(event);

    if (claimResult.status === "DUPLICATE") {
      return {
        status: "DUPLICATE",
        eventId: event.eventId,
        actionIds: [],
      };
    }

    const claim = claimResult.claim;

    try {
      const result = await this.runtime.handle(event);

      if (result.status !== "PROCESSED") {
        throw new Error("Runtime returned an unsupported status.");
      }

      if (
        !Array.isArray(result.actionIds) ||
        result.actionIds.some(
          (id) => typeof id !== "string" || !id.trim()
        )
      ) {
        throw new Error("Runtime returned invalid action IDs.");
      }

      await this.repository.complete(claim, result);

      return {
        status: "PROCESSED",
        eventId: event.eventId,
        actionIds: result.actionIds,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown event processing failure.";

      if (claim.attempt >= this.maxAttempts) {
        await this.repository.fail(claim, message);

        return {
          status: "FAILED",
          eventId: event.eventId,
        };
      }

      const retryAt = new Date(
        this.clock() +
          this.retryDelayMs * Math.pow(2, claim.attempt - 1)
      ).toISOString();

      await this.repository.scheduleRetry(
        claim,
        message,
        retryAt
      );

      return {
        status: "RETRY_SCHEDULED",
        eventId: event.eventId,
        retryAt,
      };
    }
  }

  private validate(event: ActionEventEnvelope): void {
    if (!event || typeof event !== "object") {
      throw new Error("Invalid action event.");
    }

    for (const field of [
      "eventId",
      "idempotencyKey",
      "correlationId",
      "eventType",
      "eventVersion",
      "occurredAt",
    ] as const) {
      if (
        typeof event[field] !== "string" ||
        !event[field].trim()
      ) {
        throw new Error(`Invalid event field: ${field}`);
      }
    }

    if (!Number.isFinite(Date.parse(event.occurredAt))) {
      throw new Error("Invalid event occurredAt timestamp.");
    }

    if (
      !event.payload ||
      typeof event.payload !== "object" ||
      Array.isArray(event.payload)
    ) {
      throw new Error("Invalid event payload.");
    }
  }
}
EOF
