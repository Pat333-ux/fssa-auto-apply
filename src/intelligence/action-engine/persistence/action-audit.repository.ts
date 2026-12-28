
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
        config.maxTransactionRetries ?? 3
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
        ? { previousStatus: record.previousStatus as ActionAuditEvent["previousStatus"] }
        : {}),
      ...(record.newStatus !== null
        ? { newStatus: record.newStatus as ActionAuditEvent["newStatus"] }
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


  async appendInTransaction(
    transaction: Prisma.TransactionClient,
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    if (
      !transaction ||
      !event ||
      !event.eventId?.trim() ||
      !event.actionId?.trim() ||
      !event.eventType?.trim() ||
      !event.actorType?.trim() ||
      !Number.isFinite(Date.parse(event.occurredAt)) ||
      !(now instanceof Date) ||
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

    const duplicate =
      await transaction.actionAuditEvent.findUnique({
        where: { eventId: event.eventId }
      });

    if (duplicate) {
      throw new Error(
        "Duplicate audit event identifier"
      );
    }

    const actionCount =
      await transaction.actionAuditEvent.count({
        where: { actionId: event.actionId }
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
        orderBy: { sequence: "desc" }
      });

    const sequence = (latest?.sequence ?? 0) + 1;
    const previousHash = latest?.hash ?? "GENESIS";
    const recordedAt = now.toISOString();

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
          previousStatus:
            event.previousStatus ?? null,
          newStatus:
            event.newStatus ?? null,
          occurredAt:
            new Date(event.occurredAt),
          reason: event.reason ?? null,
          metadata: event.metadata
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

  async append(
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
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

    const recordedAt = now.toISOString();
    const maxRetries = this.config.maxTransactionRetries ?? 3;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (transaction) => {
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
                  metadata: event.metadata
                    ? event.metadata as Prisma.InputJsonValue
                    : undefined,
                  eventPayload: JSON.stringify(event),
                  previousHash,
                  hash: eventHash,
                  createdAt: new Date(recordedAt)
                }
              });

            return this.mapRecord(created);
          },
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

    let previousHash = "GENESIS";

    for (let index = 0; index < records.length; index++) {
      const record = records[index];

      if (
        record.sequence !== index + 1 ||
        record.previousHash !== previousHash
      ) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          error: "Audit sequence or hash linkage mismatch"
        };
      }

      if (!record.eventPayload) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          error: "Legacy audit record has no preserved event payload; integrity cannot be verified"
        };
      }

      const event = this.mapRecord(record).event;

      const expectedHash = this.createHash(
        event,
        record.sequence,
        previousHash,
        record.createdAt.toISOString()
      );

      const expected = Buffer.from(expectedHash, "hex");
      const actual = Buffer.from(record.hash, "hex");

      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      ) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          error: "Audit record integrity verification failed"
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
