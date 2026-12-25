
import {
  createHmac,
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

type StoredAuditEvent =
  Prisma.ActionAuditEventGetPayload<Record<string, never>>;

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

    const retries = config.maxTransactionRetries ?? 3;

    if (
      !Number.isInteger(retries) ||
      retries < 0
    ) {
      throw new Error(
        "Maximum transaction retries must be a non-negative integer"
      );
    }

    this.prisma = prisma;
    this.config = {
      ...config,
      maxTransactionRetries: retries
    };
  }

  /**
   * Produce a deterministic representation of event metadata.
   * This prevents object-property ordering from changing an HMAC.
   */
  private normalizeMetadata(
    metadata: ActionAuditEvent["metadata"]
  ): ActionAuditEvent["metadata"] {
    if (!metadata) {
      return undefined;
    }

    return Object.fromEntries(
      Object.entries(metadata).sort(
        ([left], [right]) => left.localeCompare(right)
      )
    );
  }

  /**
   * Normalize the event before hashing and persistence.
   * The same normalized event is reconstructed during verification.
   */
  private normalizeEvent(
    event: ActionAuditEvent
  ): ActionAuditEvent {
    return {
      eventId: event.eventId,
      actionId: event.actionId,
      eventType: event.eventType,
      actorType: event.actorType,
      ...(event.actorReference !== undefined
        ? { actorReference: event.actorReference }
        : {}),
      ...(event.previousStatus !== undefined
        ? { previousStatus: event.previousStatus }
        : {}),
      ...(event.newStatus !== undefined
        ? { newStatus: event.newStatus }
        : {}),
      ...(event.reason !== undefined
        ? { reason: event.reason }
        : {}),
      occurredAt: new Date(event.occurredAt).toISOString(),
      ...(event.metadata !== undefined
        ? { metadata: this.normalizeMetadata(event.metadata) }
        : {})
    };
  }

  /**
   * HMAC-SHA256 over the normalized event and chain metadata.
   */
  private createHash(
    event: ActionAuditEvent,
    sequence: number,
    previousHash: string,
    recordedAt: string
  ): string {
    const payload = JSON.stringify({
      event: this.normalizeEvent(event),
      sequence,
      previousHash,
      recordedAt
    });

    return createHmac(
      "sha256",
      this.config.hmacSecret
    )
      .update(payload, "utf8")
      .digest("hex");
  }

  /**
   * Reconstruct the shared event contract from a database record.
   */
  private mapRecord(
    record: StoredAuditEvent
  ): PersistentAuditRecord {
    const event: ActionAuditEvent = {
      eventId: record.eventId,
      actionId: record.actionId,
      eventType:
        record.eventType as ActionAuditEvent["eventType"],
      actorType:
        record.actorType as ActionAuditEvent["actorType"],
      ...(record.actorId !== null
        ? { actorReference: record.actorId }
        : {}),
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
      occurredAt: record.occurredAt.toISOString(),
      ...(record.reason !== null
        ? { reason: record.reason }
        : {}),
      ...(record.metadata !== null
        ? {
            metadata:
              record.metadata as ActionAuditEvent["metadata"]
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

  /**
   * Validate and persist one immutable audit event.
   */
  async append(
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    if (
      !event ||
      typeof event.eventId !== "string" ||
      !event.eventId.trim() ||
      typeof event.actionId !== "string" ||
      !event.actionId.trim() ||
      !event.eventType ||
      !event.actorType ||
      (event.actorReference !== undefined &&
        !event.actorReference.trim()) ||
      (event.reason !== undefined &&
        !event.reason.trim()) ||
      !Number.isFinite(Date.parse(event.occurredAt)) ||
      !Number.isFinite(now.getTime())
    ) {
      throw new Error("Invalid audit event");
    }

    const normalizedEvent = this.normalizeEvent(event);
    const recordedAt = now.toISOString();
    const maxRetries = this.config.maxTransactionRetries ?? 3;

    for (
      let attempt = 0;
      attempt <= maxRetries;
      attempt++
    ) {
      try {
        return await this.prisma.$transaction(
          async (transaction) => {
            const duplicate =
              await transaction.actionAuditEvent.findUnique({
                where: {
                  eventId: normalizedEvent.eventId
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
                  actionId: normalizedEvent.actionId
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
              normalizedEvent,
              sequence,
              previousHash,
              recordedAt
            );

            const created =
              await transaction.actionAuditEvent.create({
                data: {
                  id: crypto.randomUUID(),
                  eventId: normalizedEvent.eventId,
                  actionId: normalizedEvent.actionId,
                  sequence,
                  eventType: normalizedEvent.eventType,
                  actorType: normalizedEvent.actorType,
                  actorId:
                    normalizedEvent.actorReference ?? null,
                  previousStatus:
                    normalizedEvent.previousStatus ?? null,
                  newStatus:
                    normalizedEvent.newStatus ?? null,
                  occurredAt: new Date(
                    normalizedEvent.occurredAt
                  ),
                  reason: normalizedEvent.reason ?? null,
                  metadata: normalizedEvent.metadata
                    ? normalizedEvent.metadata as Prisma.InputJsonValue
                    : undefined,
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

  /**
   * Retrieve audit records for one action.
   */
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

  /**
   * Retrieve the complete audit history.
   */
  async getAll(): Promise<PersistentAuditRecord[]> {
    const records =
      await this.prisma.actionAuditEvent.findMany({
        orderBy: { sequence: "asc" }
      });

    return records.map((record) =>
      this.mapRecord(record)
    );
  }

  /**
   * Retrieve the most recent audit record.
   */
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
   * Verify the complete global audit hash chain.
   */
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
          error:
            "Audit sequence or hash linkage mismatch"
        };
      }

      if (!/^[a-f0-9]{64}$/i.test(record.hash)) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          error: "Audit record contains an invalid hash"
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
