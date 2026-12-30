
import {
  ActionAuditEvent
} from "./types.js";
import {
  createHash,
  createHmac,
  timingSafeEqual
} from "node:crypto";

export interface AuditRecord {
  event: ActionAuditEvent;
  sequence: number;
  previousHash: string;
  eventHash: string;
  recordedAt: string;
}

export interface AuditVerificationResult {
  valid: boolean;
  verifiedRecords: number;
  failedSequence?: number;
  error?: string;
}

export interface AuditEngineConfig {
  hmacSecret: string;
  maxRecordsPerAction: number;
}

export class ActionAuditEngine {
  private readonly records: AuditRecord[] = [];
  private readonly config: AuditEngineConfig;

  constructor(config: AuditEngineConfig) {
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

    this.config = config;
  }

  record(
    event: ActionAuditEvent,
    now: Date = new Date()
  ): AuditRecord {
    if (
      !event.eventId ||
      !event.actionId ||
      !event.eventType ||
      !event.actorType ||
      !Number.isFinite(Date.parse(event.occurredAt))
    ) {
      throw new Error("Invalid audit event");
    }

    const actionRecords = this.records.filter(
      record => record.event.actionId === event.actionId
    );

    if (
      actionRecords.length >=
      this.config.maxRecordsPerAction
    ) {
      throw new Error(
        "Maximum audit records reached for action"
      );
    }

    if (
      this.records.some(
        record => record.event.eventId === event.eventId
      )
    ) {
      throw new Error("Duplicate audit event identifier");
    }

    const previousHash =
      this.records.length > 0
        ? this.records[this.records.length - 1].eventHash
        : "GENESIS";

    const sequence = this.records.length + 1;

    const recordedAt = now.toISOString();

    const payload = JSON.stringify({
      event,
      sequence,
      previousHash,
      recordedAt
    });

    const eventHash = createHmac(
      "sha256",
      this.config.hmacSecret
    )
      .update(payload)
      .digest("hex");

    const record: AuditRecord = {
      event,
      sequence,
      previousHash,
      eventHash,
      recordedAt
    };

    this.records.push(record);

    return record;
  }

  verify(): AuditVerificationResult {
    let previousHash = "GENESIS";

    for (
      let index = 0;
      index < this.records.length;
      index++
    ) {
      const record = this.records[index];

      if (
        record.sequence !== index + 1 ||
        record.previousHash !== previousHash
      ) {
        return {
          valid: false,
          verifiedRecords: index,
          failedSequence: record.sequence,
          error: "Audit chain sequence or linkage mismatch"
        };
      }

      const payload = JSON.stringify({
        event: record.event,
        sequence: record.sequence,
        previousHash: record.previousHash,
        recordedAt: record.recordedAt
      });

      const expectedHash = createHmac(
        "sha256",
        this.config.hmacSecret
      )
        .update(payload)
        .digest("hex");

      const expected = Buffer.from(
        expectedHash,
        "hex"
      );

      const actual = Buffer.from(
        record.eventHash,
        "hex"
      );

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

      previousHash = record.eventHash;
    }

    return {
      valid: true,
      verifiedRecords: this.records.length
    };
  }

  getByAction(
    actionId: string
  ): AuditRecord[] {
    return this.records
      .filter(
        record => record.event.actionId === actionId
      )
      .map(record => ({ ...record }));
  }

  getAll(): AuditRecord[] {
    return this.records.map(record => ({
      ...record
    }));
  }

  getLatest(): AuditRecord | undefined {
    const latest =
      this.records[this.records.length - 1];

    return latest ? { ...latest } : undefined;
  }
}
