
export type FssaRuntimeEventType =
  | "APPLICATION_SUBMITTED"
  | "AGENCY_NOTICE_RECEIVED"
  | "OBLIGATION_CREATED"
  | "DEADLINE_APPROACHING"
  | "REDETERMINATION_DUE";

export interface FssaRuntimeEvent {
  eventId: string;
  eventType: FssaRuntimeEventType;
  eventVersion: string;
  occurredAt: string;
  receivedAt?: string;
  correlationId?: string;
  idempotencyKey?: string;

  residentReference: string;
  caseReference?: string;

  source: {
    type: "APPLICATION" | "AGENCY" | "WORKER" | "SYSTEM";
    id: string;
  };

  details?: {
    program?: string;
    deadline?: string;
    noticeReference?: string;
    obligationReference?: string;
    description?: string;
  };
}

export interface ActionEngineInput {
  eventId: string;
  eventType: FssaRuntimeEventType;
  eventVersion: string;
  occurredAt: string;
  receivedAt: string;
  correlationId: string;
  idempotencyKey: string;

  residentReference: string;
  caseReference?: string;

  source: {
    type: string;
    id: string;
  };

  context: {
    program?: string;
    deadline?: string;
    noticeReference?: string;
    obligationReference?: string;
    description?: string;
  };
}

export interface ActionEngineResult {
  status: "PROCESSED" | "NO_ACTION" | "REJECTED";
  actionsCreated: number;
  actionIds: string[];
  message?: string;
}

export interface ActionEngineRuntimePort {
  process(
    input: ActionEngineInput
  ): Promise<ActionEngineResult>;
}

export interface RuntimeAdapterConfig {
  now?: () => Date;
  maxDescriptionLength?: number;
}

export interface RuntimeAdapterResult {
  accepted: boolean;
  status:
    | "PROCESSED"
    | "NO_ACTION"
    | "REJECTED"
    | "FAILED";

  eventId: string;
  correlationId?: string;
  actionsCreated: number;
  actionIds: string[];
  message: string;
}

export class ActionEngineRuntimeAdapter {
  private readonly now: () => Date;
  private readonly maxDescriptionLength: number;

  constructor(
    private readonly engine: ActionEngineRuntimePort,
    config: RuntimeAdapterConfig = {}
  ) {
    this.now = config.now ?? (() => new Date());
    this.maxDescriptionLength =
      config.maxDescriptionLength ?? 1000;
  }

  async handle(
    event: FssaRuntimeEvent
  ): Promise<RuntimeAdapterResult> {
    const validation = this.validate(event);

    if (!validation.valid) {
      return this.failure(
        event?.eventId ?? "UNKNOWN",
        "REJECTED",
        validation.message
      );
    }

    const receivedAt =
      event.receivedAt ?? this.now().toISOString();

    const correlationId =
      event.correlationId ?? event.eventId;

    const idempotencyKey =
      event.idempotencyKey ??
      `${event.source.type}:${event.source.id}:${event.eventId}`;

    const input: ActionEngineInput = {
      eventId: event.eventId,
      eventType: event.eventType,
      eventVersion: event.eventVersion,
      occurredAt: event.occurredAt,
      receivedAt,
      correlationId,
      idempotencyKey,

      residentReference: event.residentReference,
      caseReference: event.caseReference,

      source: {
        type: event.source.type,
        id: event.source.id
      },

      context: this.normalizeContext(event.details)
    };

    try {
      const result = await this.engine.process(input);

      if (
        !result ||
        !["PROCESSED", "NO_ACTION", "REJECTED"].includes(
          result.status
        ) ||
        !Number.isInteger(result.actionsCreated) ||
        result.actionsCreated < 0 ||
        !Array.isArray(result.actionIds)
      ) {
        return this.failure(
          event.eventId,
          "FAILED",
          "The action engine returned an invalid result."
        );
      }

      if (
        result.status === "PROCESSED" &&
        result.actionsCreated !== result.actionIds.length
      ) {
        return this.failure(
          event.eventId,
          "FAILED",
          "The action engine returned inconsistent action counts."
        );
      }

      return {
        accepted: result.status !== "REJECTED",
        status: result.status,
        eventId: event.eventId,
        correlationId,
        actionsCreated: result.actionsCreated,
        actionIds: result.actionIds,
        message:
          result.message ??
          this.defaultMessage(result.status)
      };
    } catch {
      return this.failure(
        event.eventId,
        "FAILED",
        "Action engine processing failed."
      );
    }
  }

  private validate(
    event: FssaRuntimeEvent
  ): { valid: boolean; message: string } {
    if (!event || typeof event !== "object") {
      return {
        valid: false,
        message: "A valid runtime event is required."
      };
    }

    if (!this.nonEmpty(event.eventId)) {
      return {
        valid: false,
        message: "Event identifier is required."
      };
    }

    if (!this.nonEmpty(event.eventVersion)) {
      return {
        valid: false,
        message: "Event version is required."
      };
    }

    const allowedTypes: FssaRuntimeEventType[] = [
      "APPLICATION_SUBMITTED",
      "AGENCY_NOTICE_RECEIVED",
      "OBLIGATION_CREATED",
      "DEADLINE_APPROACHING",
      "REDETERMINATION_DUE"
    ];

    if (!allowedTypes.includes(event.eventType)) {
      return {
        valid: false,
        message: "Unsupported FSSA event type."
      };
    }

    if (
      !this.nonEmpty(event.residentReference) ||
      !this.nonEmpty(event.source?.id) ||
      !this.nonEmpty(event.source?.type)
    ) {
      return {
        valid: false,
        message: "Resident and source references are required."
      };
    }

    if (
      !["APPLICATION", "AGENCY", "WORKER", "SYSTEM"].includes(
        event.source.type
      )
    ) {
      return {
        valid: false,
        message: "Unsupported event source type."
      };
    }

    if (!this.validDate(event.occurredAt)) {
      return {
        valid: false,
        message: "Event occurrence timestamp is invalid."
      };
    }

    if (
      event.receivedAt &&
      !this.validDate(event.receivedAt)
    ) {
      return {
        valid: false,
        message: "Event receipt timestamp is invalid."
      };
    }

    if (
      event.details?.deadline &&
      !this.validDate(event.details.deadline)
    ) {
      return {
        valid: false,
        message: "Event deadline timestamp is invalid."
      };
    }

    if (
      event.details?.description &&
      event.details.description.length >
        this.maxDescriptionLength
    ) {
      return {
        valid: false,
        message: "Event description exceeds the allowed length."
      };
    }

    return {
      valid: true,
      message: "Event validation successful."
    };
  }

  private normalizeContext(
    details?: FssaRuntimeEvent["details"]
  ): ActionEngineInput["context"] {
    if (!details) {
      return {};
    }

    return {
      program: this.optionalString(details.program),
      deadline: this.optionalString(details.deadline),
      noticeReference: this.optionalString(
        details.noticeReference
      ),
      obligationReference: this.optionalString(
        details.obligationReference
      ),
      description: this.optionalString(details.description)
    };
  }

  private optionalString(value?: string): string | undefined {
    if (typeof value !== "string") {
      return undefined;
    }

    const normalized = value.trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  private nonEmpty(value?: string): boolean {
    return typeof value === "string" && value.trim().length > 0;
  }

  private validDate(value: string): boolean {
    return (
      typeof value === "string" &&
      !Number.isNaN(Date.parse(value))
    );
  }

  private defaultMessage(
    status: ActionEngineResult["status"]
  ): string {
    switch (status) {
      case "PROCESSED":
        return "Runtime event processed successfully.";

      case "NO_ACTION":
        return "Event processed; no resident action was required.";

      case "REJECTED":
        return "The action engine rejected the event.";
    }
  }

  private failure(
    eventId: string,
    status: "REJECTED" | "FAILED",
    message: string
  ): RuntimeAdapterResult {
    return {
      accepted: false,
      status,
      eventId,
      actionsCreated: 0,
      actionIds: [],
      message
    };
  }
}
