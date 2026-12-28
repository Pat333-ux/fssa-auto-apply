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
  | {
      status: "CLAIMED";
      claim: ActionEventClaim;
    }
  | {
      status: "DUPLICATE";
    };

export interface ActionEventRepositoryPort {
  claim(event: ActionEventEnvelope): Promise<ActionEventClaimResult>;

  complete(
    claim: ActionEventClaim,
    result: ActionEventRuntimeResult
  ): Promise<void>;

  scheduleRetry(
    claim: ActionEventClaim,
    error: string,
    retryAt: Date
  ): Promise<void>;

  fail(
    claim: ActionEventClaim,
    error: string
  ): Promise<void>;
}

export interface ActionEventRuntimeResult {
  status: "PROCESSED";
  actionIds: string[];
}

export interface ActionEventRuntimePort {
  handle(
    event: ActionEventEnvelope
  ): Promise<ActionEventRuntimeResult>;
}

export interface ActionEventProcessorOptions {
  runtime: ActionEventRuntimePort;
  repository: ActionEventRepositoryPort;
  clock?: () => number;
  maxAttempts?: number;
  retryDelayMs?: number;
}

export interface ActionEventProcessResult {
  status: "PROCESSED" | "DUPLICATE" | "RETRY_SCHEDULED" | "FAILED";
  eventId: string;
  actionIds: string[];
  retryAt?: Date;
  message?: string;
}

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
      throw new Error("Invalid maximum attempt count.");
    }

    if (
      !Number.isFinite(this.retryDelayMs) ||
      this.retryDelayMs < 0
    ) {
      throw new Error("Invalid retry delay.");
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
        message: "Event was already claimed or processed."
      };
    }

    const claim = claimResult.claim;

    try {
      const result = await this.runtime.handle(event);

      if (
        result.status !== "PROCESSED" ||
        !Array.isArray(result.actionIds) ||
        result.actionIds.some(
          (id) => typeof id !== "string" || id.length === 0
        )
      ) {
        throw new Error("Invalid action runtime result.");
      }

      await this.repository.complete(claim, result);

      return {
        status: "PROCESSED",
        eventId: event.eventId,
        actionIds: result.actionIds,
        message: "Event processed successfully."
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown event-processing error.";

      if (claim.attempt >= this.maxAttempts) {
        await this.repository.fail(claim, message);

        return {
          status: "FAILED",
          eventId: event.eventId,
          actionIds: [],
          message
        };
      }

      const retryAt = new Date(
        this.clock() +
          this.retryDelayMs *
            Math.pow(2, Math.max(0, claim.attempt - 1))
      );

      await this.repository.scheduleRetry(
        claim,
        message,
        retryAt
      );

      return {
        status: "RETRY_SCHEDULED",
        eventId: event.eventId,
        actionIds: [],
        retryAt,
        message
      };
    }
  }

  private validate(event: ActionEventEnvelope): void {
    if (!event || typeof event !== "object") {
      throw new Error("Invalid action event.");
    }

    if (
      !event.eventId?.trim() ||
      !event.idempotencyKey?.trim() ||
      !event.correlationId?.trim() ||
      !event.eventType?.trim()
    ) {
      throw new Error("Required event identifiers are missing.");
    }

    if (
      typeof event.eventVersion !== "string" ||
      !/^\d+\.\d+$/.test(event.eventVersion)
    ) {
      throw new Error("Invalid event version.");
    }

    if (
      typeof event.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(event.occurredAt))
    ) {
      throw new Error("Invalid event timestamp.");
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
