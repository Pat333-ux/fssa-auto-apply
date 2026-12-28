
import {
  ActionAuditRepository,
  type PersistentAuditRecord
} from "./action-audit.repository.js";

import type {
  ActionAuditEvent
} from "../types.js";

export interface AuditVerificationResult {
  valid: boolean;
  verifiedRecords: number;
  failedSequence?: number;
  error?: string;
}

export interface ActionAuditServiceConfig {
  allowAuditReads?: boolean;
}

export class ActionAuditService {
  private readonly repository: ActionAuditRepository;
  private readonly config: Required<ActionAuditServiceConfig>;

  constructor(
    repository: ActionAuditRepository,
    config: ActionAuditServiceConfig = {}
  ) {
    this.repository = repository;

    this.config = {
      allowAuditReads: config.allowAuditReads ?? true
    };
  }

  /**
   * Persist a new audit event.
   */
  async record(
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    this.validateEvent(event);

    return this.repository.append(event, now);
  }

  /**
   * Record an audit event inside an existing
   * Prisma transaction.
   */
  async recordInTransaction(
    transaction: import("@prisma/client").Prisma.TransactionClient,
    event: ActionAuditEvent,
    now: Date = new Date()
  ): Promise<PersistentAuditRecord> {
    this.validateEvent(event);

    if (
      !(now instanceof Date) ||
      !Number.isFinite(now.getTime())
    ) {
      throw new Error("Invalid audit timestamp");
    }

    return this.repository.appendInTransaction(
      transaction,
      event,
      now
    );
  }

  /**
   * Retrieve audit history for one action.
   */
  async getActionHistory(
    actionId: string
  ): Promise<PersistentAuditRecord[]> {
    this.assertReadsEnabled();

    if (!actionId || !actionId.trim()) {
      throw new Error("Action identifier is required");
    }

    return this.repository.getByAction(actionId);
  }

  /**
   * Retrieve the complete audit history.
   */
  async getAllHistory(): Promise<PersistentAuditRecord[]> {
    this.assertReadsEnabled();

    return this.repository.getAll();
  }

  /**
   * Retrieve the most recent audit record.
   */
  async getLatestRecord():
    Promise<PersistentAuditRecord | undefined> {
    this.assertReadsEnabled();

    return this.repository.getLatest();
  }

  /**
   * Verify the integrity of the persistent audit chain.
   */
  async verifyIntegrity(): Promise<AuditVerificationResult> {
    this.assertReadsEnabled();

    return this.repository.verifyChain();
  }

  /**
   * Validate required audit-event fields before persistence.
   */
  private validateEvent(event: ActionAuditEvent): void {
    if (!event || typeof event !== "object") {
      throw new Error("Audit event is required");
    }

    const requiredFields: Array<keyof ActionAuditEvent> = [
      "eventId",
      "actionId",
      "eventType",
      "actorType",
      "occurredAt"
    ];

    for (const field of requiredFields) {
      const value = event[field];

      if (
        typeof value !== "string" ||
        value.trim().length === 0
      ) {
        throw new Error(
          `Audit event field '${String(field)}' is required`
        );
      }
    }

    if (!Number.isFinite(Date.parse(event.occurredAt))) {
      throw new Error("Audit event timestamp is invalid");
    }

    if (
      event.actorReference !== undefined &&
      (
        typeof event.actorReference !== "string" ||
        event.actorReference.trim().length === 0
      )
    ) {
      throw new Error("Audit actor reference is invalid");
    }

    if (
      event.reason !== undefined &&
      (
        typeof event.reason !== "string" ||
        event.reason.trim().length === 0
      )
    ) {
      throw new Error("Audit reason is invalid");
    }

    if (
      event.metadata !== undefined &&
      (
        event.metadata === null ||
        typeof event.metadata !== "object" ||
        Array.isArray(event.metadata)
      )
    ) {
      throw new Error("Audit event metadata must be an object");
    }
  }

  private assertReadsEnabled(): void {
    if (!this.config.allowAuditReads) {
      throw new Error(
        "Audit history retrieval is disabled"
      );
    }
  }
}
