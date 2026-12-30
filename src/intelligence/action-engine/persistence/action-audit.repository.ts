
import {
  createHmac,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import {
  Prisma,
  PrismaClient
} from "@prisma/client";

import type {
  ActionAuditEvent
} from "../types.js";

export interface PersistentAuditRecord {
  event: ActionAuditEvent;
  sequence: number;
  previousHash: string;
  eventHash: string;
  recordedAt: string;
}

export interface ActionAuditRepositoryConfig {
  hmacSecret: string;
  maxRecordsPerAction: number;
  maxTransactionRetries?: number;
}

export type AuditVerificationFailureCategory =
  | "SEQUENCE_OR_LINKAGE"
  | "MISSING_EVENT_PAYLOAD"
  | "INVALID_EVENT_PAYLOAD_JSON"
  | "INVALID_EVENT_PAYLOAD_STRUCTURE"
  | "DATABASE_COLUMN_MISMATCH"
  | "HMAC_INTEGRITY_FAILURE"
  | "DATABASE_READ_FAILURE"
  | "UNKNOWN";

export interface AuditVerificationReport {
  valid: boolean;
  totalRecords: number;
  verifiedRecords: number;
  failedSequence?: number;
  failureCategory?: AuditVerificationFailureCategory;
  error?: string;
  verifiedAt: string;
}

type AuditVerificationResult =
  | {
      valid: true;
      verifiedRecords: number;
    }
  | {
      valid: false;
      verifiedRecords: number;
      failedSequence: number;
      failureCategory: AuditVerificationFailureCategory;
      error: string;
    };

export class ActionAuditRepository {
  private readonly prisma: PrismaClient;
  private readonly config: ActionAuditRepositoryConfig;

  constructor(
    prisma: PrismaClient,
    config: ActionAuditRepositoryConfig
  ) {
    if (
      !config.hmacSecret ||
      Buffer.byteLength(config.hmacSecret) < 32
    ) {
      throw new Error(
        "Audit HMAC secret must contain at least 32 bytes"
      );
    }

    if (
      !Number.isInteger(config.maxRecordsPerAction) ||
      config.maxRecordsPerAction < 1
    ) {
      throw new Error(
        "Maximum audit records must be a positive integer"
      );
    }

    this.prisma = prisma;
    this.config = {
      ...config,
      maxTransactionRetries:
        config.maxTransactionRetries ?? 8
    };
  }

  private createHash(
    event: ActionAuditEvent,
    sequence: number,
    previousHash: string,
    recordedAt: string
  ): string {
    const payload = JSON.stringify({
      event,
      sequence,
      previousHash,
      recordedAt
    });

    return createHmac(
      "sha256",
      this.config.hmacSecret
    )
      .update(payload)
      .digest("hex");
  }

  private mapRecord(
    record: {
      eventId: string;
      actionId: string;
      sequence: number;
      eventType: string;
      actorType: string;
      actorId: string | null;
      previousStatus: string | null;
      newStatus: string | null;
      occurredAt: Date;
      reason: string | null;
      metadata: Prisma.JsonValue | null;
      eventPayload: string | null;
      previousHash: string | null;
      hash: string;
      createdAt: Date;
    }
  ): PersistentAuditRecord {
    const event: ActionAuditEvent = record.eventPayload
      ? JSON.parse(record.eventPayload) as ActionAuditEvent
      : {
          eventId: record.eventId,
          actionId: record.actionId,
          eventType: record.eventType as ActionAuditEvent["eventType"],
          actorType: record.actorType as ActionAuditEvent["actorType"],
          ...(record.previousStatus !== null
            ? {
                previousStatus:
                  record.previousStatus as ActionAuditEvent["previousStatus"]
              }
            : {}),
          ...(record.newStatus !== null
            ? {
                newStatus:
                  record.newStatus as ActionAuditEvent["newStatus"]
              }
            : {}),
          ...(record.actorId !== null
            ? { actorReference: record.actorId }
            : {}),
          occurredAt: record.occurredAt.toISOString(),
          ...(record.reason !== null
            ? { reason: record.reason }
            : {}),
          ...(record.metadata !== null &&
          typeof record.metadata === "object" &&
          !Array.isArray(record.metadata)
            ? {
                metadata: record.metadata as Record<
                  string,
                  string | number | boolean | null
                >
              }
            : {})
        };

    return {
      event,
      sequence: record.sequence,
      previousHash: record.previousHash ?? "GENESIS",
      eventHash: record.hash,
      recordedAt: record.createdAt.toISOString()
    };
  }


  private validateEvent(
    event: ActionAuditEvent,
    now: Date
  ): void {
    if (
      !event.eventId ||
      !event.actionId ||
      !event.eventType ||
      !event.actorType ||
      !Number.isFinite(Date.parse(event.occurredAt)) ||
      !Number.isFinite(now.getTime())
    ) {
      throw new Error("Invalid audit event");
    }

    if (
      event.actorReference !== undefined &&
      !event.actorReference.trim()
    ) {
      throw new Error("Invalid audit actor reference");
    }

    if (
      event.reason !== undefined &&
      !event.reason.trim()
    ) {
      throw new Error("Invalid audit reason");
    }
  }

  /**
   * Append an audit event using an existing Prisma transaction.
   *
   * The caller owns the transaction and its isolation level.
   * Use Serializable isolation when coordinating writes to
   * the global audit sequence and hash chain.
   *
   * This method deliberately does not open a nested transaction.
   */
  async appendInTransaction(
    transaction: Prisma.TransactionClient,
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    this.validateEvent(event, now);

    const recordedAt = now.toISOString();

    const duplicate =
      await transaction.actionAuditEvent.findUnique({
        where: {
          eventId: event.eventId
        }
      });

    if (duplicate) {
      throw new Error(
        "Duplicate audit event identifier"
      );
    }

    const actionCount =
      await transaction.actionAuditEvent.count({
        where: {
          actionId: event.actionId
        }
      });

    if (
      actionCount >= this.config.maxRecordsPerAction
    ) {
      throw new Error(
        "Maximum audit records reached for action"
      );
    }

    const latest =
      await transaction.actionAuditEvent.findFirst({
        orderBy: {
          sequence: "desc"
        }
      });

    const sequence = (latest?.sequence ?? 0) + 1;
    const previousHash = latest?.hash ?? "GENESIS";

    const eventHash = this.createHash(
      event,
      sequence,
      previousHash,
      recordedAt
    );

    const created =
      await transaction.actionAuditEvent.create({
        data: {
          id: randomUUID(),
          eventId: event.eventId,
          actionId: event.actionId,
          sequence,
          eventType: event.eventType,
          actorType: event.actorType,
          actorId: event.actorReference ?? null,
          previousStatus: event.previousStatus ?? null,
          newStatus: event.newStatus ?? null,
          occurredAt: new Date(event.occurredAt),
          reason: event.reason ?? null,
          metadata: event.metadata !== undefined
            ? event.metadata as Prisma.InputJsonValue
            : undefined,
          eventPayload: JSON.stringify(event),
          previousHash,
          hash: eventHash,
          createdAt: new Date(recordedAt)
        }
      });

    return this.mapRecord(created);
  }

  /**
   * Standalone append operation.
   *
   * Retains the existing retry behavior for serializable
   * transaction conflicts.
   */
  async append(
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    this.validateEvent(event, now);

    const maxRetries =
      this.config.maxTransactionRetries ?? 3;

    for (
      let attempt = 0;
      attempt <= maxRetries;
      attempt++
    ) {
      try {
        return await this.prisma.$transaction(
          async (transaction) =>
            this.appendInTransaction(
              transaction,
              event,
              now
            ),
          {
            isolationLevel:
              Prisma.TransactionIsolationLevel.Serializable
          }
        );
      } catch (error) {
        const retryable =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034";

        if (!retryable || attempt === maxRetries) {
          throw error;
        }

        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(50 * 2 ** attempt, 1000) +
              Math.floor(Math.random() * 100)
          )
        );
      }
    }

    throw new Error(
      "Audit persistence failed after transaction retries"
    );
  }

  async getByAction(
    actionId: string
  ): Promise<PersistentAuditRecord[]> {
    if (!actionId.trim()) {
      throw new Error("Action identifier is required");
    }

    const records =
      await this.prisma.actionAuditEvent.findMany({
        where: { actionId },
        orderBy: { sequence: "asc" }
      });

    return records.map((record) =>
      this.mapRecord(record)
    );
  }

  async getAll(): Promise<PersistentAuditRecord[]> {
    const records =
      await this.prisma.actionAuditEvent.findMany({
        orderBy: { sequence: "asc" }
      });

    return records.map((record) =>
      this.mapRecord(record)
    );
  }

  async getLatest(): Promise<
    PersistentAuditRecord | undefined
  > {
    const record =
      await this.prisma.actionAuditEvent.findFirst({
        orderBy: { sequence: "desc" }
      });

    return record
      ? this.mapRecord(record)
      : undefined;
  }

  /**
   * Generate a structured integrity report without changing
   * the existing verifyChain() response contract.
   */
  async verifyChainDetailed(): Promise<AuditVerificationReport> {
    const verifiedAt = new Date().toISOString();

    let records: Awaited<ReturnType<PrismaClient["actionAuditEvent"]["findMany"]>>;

    try {
      records = await this.prisma.actionAuditEvent.findMany({
        orderBy: { sequence: "asc" }
      });
    } catch {
      return {
        valid: false,
        totalRecords: 0,
        verifiedRecords: 0,
        failureCategory: "DATABASE_READ_FAILURE",
        error: "Unable to retrieve audit records for integrity verification",
        verifiedAt
      };
    }

    const result = await this.verifyRecords(records);

    if (result.valid) {
      return {
        valid: true,
        totalRecords: records.length,
        verifiedRecords: result.verifiedRecords,
        verifiedAt
      };
    }

    return {
      valid: false,
      totalRecords: records.length,
      verifiedRecords: result.verifiedRecords,
      failedSequence: result.failedSequence,
      failureCategory: result.failureCategory,
      error: result.error,
      verifiedAt
    };
  }

  async verifyChain(): Promise<{
    valid: boolean;
    verifiedRecords: number;
    failedSequence?: number;
    error?: string;
  }> {
    const records =
      await this.prisma.actionAuditEvent.findMany({
        orderBy: { sequence: "asc" }
      });

    const result = await this.verifyRecords(records);

    if (result.valid) {
      return {
        valid: true,
        verifiedRecords: result.verifiedRecords
      };
    }

    return {
      valid: false,
      verifiedRecords: result.verifiedRecords,
      failedSequence: result.failedSequence,
      error: result.error
    };
  }

  private isValidEventPayload(
    value: unknown
  ): value is ActionAuditEvent {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return false;
    }

    const event = value as Record<string, unknown>;

    const eventTypes = [
      "ACTION_DETECTED",
      "PRIORITY_ASSESSED",
      "RECOMMENDATION_CREATED",
      "HUMAN_REVIEW_REQUESTED",
      "ACTION_APPROVED",
      "ACTION_STARTED",
      "ACTION_COMPLETED",
      "ACTION_DISMISSED",
      "ACTION_EXPIRED"
    ];

    const statuses = [
      "DETECTED",
      "PENDING_REVIEW",
      "RECOMMENDED",
      "APPROVED",
      "IN_PROGRESS",
      "COMPLETED",
      "DISMISSED",
      "EXPIRED"
    ];

    const actorTypes = [
      "SYSTEM",
      "OPERATOR",
      "RESIDENT"
    ];

    const isNonEmptyString = (item: unknown): boolean =>
      typeof item === "string" && item.trim().length > 0;

    if (
      !isNonEmptyString(event.eventId) ||
      !isNonEmptyString(event.actionId) ||
      !eventTypes.includes(event.eventType as string) ||
      !actorTypes.includes(event.actorType as string) ||
      typeof event.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(event.occurredAt))
    ) {
      return false;
    }

    if (
      event.previousStatus !== undefined &&
      !statuses.includes(event.previousStatus as string)
    ) {
      return false;
    }

    if (
      event.newStatus !== undefined &&
      !statuses.includes(event.newStatus as string)
    ) {
      return false;
    }

    if (
      event.actorReference !== undefined &&
      !isNonEmptyString(event.actorReference)
    ) {
      return false;
    }

    if (
      event.reason !== undefined &&
      !isNonEmptyString(event.reason)
    ) {
      return false;
    }

    if (event.metadata !== undefined) {
      if (
        !event.metadata ||
        typeof event.metadata !== "object" ||
        Array.isArray(event.metadata)
      ) {
        return false;
      }

      const metadata = event.metadata as Record<string, unknown>;

      if (
        Object.values(metadata).some((item) =>
          item !== null &&
          typeof item !== "string" &&
          typeof item !== "boolean" &&
          !(typeof item === "number" && Number.isFinite(item))
        )
      ) {
        return false;
      }
    }

    return true;
  }

  private async verifyRecords(
    records: Awaited<
      ReturnType<PrismaClient["actionAuditEvent"]["findMany"]>
    >
  ): Promise<AuditVerificationResult> {
    const stableJson = (value: unknown): string => {
      if (Array.isArray(value)) {
        return `[${value.map(stableJson).join(",")}]`;
      }

      if (value !== null && typeof value === "object") {
        const object = value as Record<string, unknown>;
        const keys = Object.keys(object).sort();

        return `{${keys.map((key) =>
          `${JSON.stringify(key)}:${stableJson(object[key])}`
        ).join(",")}}`;
      }

      return JSON.stringify(value) ?? "undefined";
    };

    let previousHash = "GENESIS";

    for (
      let index = 0;
      index < records.length;
      index++
    ) {
      const record = records[index];

      if (
        record.sequence !== index + 1 ||
        record.previousHash !== previousHash
      ) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "SEQUENCE_OR_LINKAGE",
          error: "Audit sequence or hash linkage mismatch"
        };
      }

      if (!record.eventPayload) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "MISSING_EVENT_PAYLOAD",
          error:
            "Legacy audit record has no preserved event payload; integrity cannot be verified"
        };
      }

      let event: ActionAuditEvent;

      try {
        event = JSON.parse(
          record.eventPayload
        ) as ActionAuditEvent;
      } catch {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "INVALID_EVENT_PAYLOAD_JSON",
          error: "Audit event payload is not valid JSON"
        };
      }

      if (!this.isValidEventPayload(event)) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "INVALID_EVENT_PAYLOAD_STRUCTURE",
          error: "Audit event payload has an invalid structure"
        };
      }

      let occurredAtMatches = false;

      try {
        occurredAtMatches =
          Number.isFinite(Date.parse(event.occurredAt)) &&
          new Date(event.occurredAt).getTime() ===
            record.occurredAt.getTime();
      } catch {
        occurredAtMatches = false;
      }

      const columnChecks = {
        eventId: event.eventId === record.eventId,
        actionId: event.actionId === record.actionId,
        eventType: event.eventType === record.eventType,
        actorType: event.actorType === record.actorType,
        actorId:
          (event.actorReference ?? null) === record.actorId,
        previousStatus:
          (event.previousStatus ?? null) === record.previousStatus,
        newStatus:
          (event.newStatus ?? null) === record.newStatus,
        occurredAt: occurredAtMatches,
        reason: (event.reason ?? null) === record.reason,
        metadata:
          stableJson(event.metadata ?? null) ===
          stableJson(record.metadata)
      };

      const mismatchedColumns = Object.entries(columnChecks)
        .filter(([, matches]) => !matches)
        .map(([column]) => column);

      if (mismatchedColumns.length > 0) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "DATABASE_COLUMN_MISMATCH",
          error:
            `Audit database columns do not match the preserved event payload: ${
              mismatchedColumns.join(", ")
            }`
        };
      }

      const expectedHash = this.createHash(
        event,
        record.sequence,
        previousHash,
        record.createdAt.toISOString()
      );

      const expected = Buffer.from(
        expectedHash,
        "hex"
      );

      const actual = Buffer.from(
        record.hash,
        "hex"
      );

      if (
        expected.length !== actual.length ||
        expected.length === 0 ||
        !timingSafeEqual(expected, actual)
      ) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          failureCategory: "HMAC_INTEGRITY_FAILURE",
          error:
            "Audit record integrity verification failed"
        };
      }

      previousHash = record.hash;
    }

    return {
      valid: true,
      verifiedRecords: records.length
    };
  }
}
