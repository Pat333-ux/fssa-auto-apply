// src/services/consent-lifecycle.ts

import { ResidentConsentSchema } from "../contracts/consent.js";
import type { z } from "zod";

/**
 * BEAST 3.0
 * Resident Consent Lifecycle Engine
 *
 * Responsibilities:
 * - Consent creation
 * - Duplicate consent protection
 * - Consent revocation
 * - Automatic expiration transitions
 * - Consent retrieval
 * - Authorization delegation
 * - Transactional audit recording
 *
 * This service contains no database-specific implementation.
 */

export type ConsentRecord = z.infer<typeof ResidentConsentSchema>;

export type ConsentLifecycleStatus =
  | "ACTIVE"
  | "REVOKED"
  | "EXPIRED";

export interface ConsentLifecycleView {
  id: string;
  residentId: string;
  status: ConsentLifecycleStatus;
  expiresAt: string;
  revokedAt: string | null;
}

/**
 * Maps the Phase 8 consent contract into lifecycle fields.
 * Implement this adapter against the exact File 1 schema.
 */
export interface ConsentRecordAdapter {
  inspect(record: ConsentRecord): ConsentLifecycleView;

  revoke(
    record: ConsentRecord,
    revokedAt: string
  ): ConsentRecord;

  expire(record: ConsentRecord, expiredAt?: string): ConsentRecord;
}

export type ConsentAuditAction =
  | "CONSENT_CREATED"
  | "CONSENT_REVOKED"
  | "CONSENT_EXPIRED";

export interface ConsentAuditEvent {
  consentId: string;
  residentId: string;
  action: ConsentAuditAction;
  occurredAt: string;
  actorId: string;
  reason?: string;
}

export interface ConsentTransaction {
  /**
   * Must lock the record against concurrent lifecycle changes.
   */
  findByIdForUpdate(
    consentId: string
  ): Promise<ConsentRecord | null>;

  findByResident(
    residentId: string
  ): Promise<ConsentRecord[]>;

  /**
   * Must atomically reject conflicting active consent.
   */
  insertIfNoActiveConflict(
    record: ConsentRecord,
    now: string
  ): Promise<boolean>;

  replace(
    record: ConsentRecord
  ): Promise<void>;

  /**
   * Audit and lifecycle changes must commit together.
   */
  appendAudit(
    event: ConsentAuditEvent
  ): Promise<void>;
}

export interface ConsentRepository {
  transaction<T>(
    operation: (
      transaction: ConsentTransaction
    ) => Promise<T>
  ): Promise<T>;
}

export interface RevokeConsentCommand {
  consentId: string;
  residentId: string;
  actorId: string;
  reason: string;
}

export interface ExpireConsentCommand {
  consentId: string;
  actorId: string;
}

export type ConsentAuthorizationResult<T> =
  | {
      outcome: "DENY";
      reason:
        | "CONSENT_NOT_FOUND"
        | "CONSENT_INACTIVE"
        | "CONSENT_EXPIRED";
    }
  | {
      outcome: "EVALUATED";
      result: T;
    };

export class ConsentLifecycleError
  extends Error {
  constructor(
    public readonly code:
      | "INVALID_CONSENT"
      | "DUPLICATE_ACTIVE_CONSENT"
      | "CONSENT_NOT_FOUND"
      | "RESIDENT_MISMATCH"
      | "INVALID_TRANSITION",
    message: string
  ) {
    super(message);
    this.name = "ConsentLifecycleError";
  }
}

export class ConsentLifecycleService {
  constructor(
    private readonly repository:
      ConsentRepository,
    private readonly adapter:
      ConsentRecordAdapter,
    private readonly clock:
      () => Date = () => new Date()
  ) {}

  private now(): string {
    return this.clock().toISOString();
  }

  private parse(
    value: unknown
  ): ConsentRecord {
    const result =
      ResidentConsentSchema.safeParse(value);

    if (!result.success) {
      throw new ConsentLifecycleError(
        "INVALID_CONSENT",
        "Consent failed contract validation."
      );
    }

    return result.data;
  }

  private inspect(
    record: ConsentRecord
  ): ConsentLifecycleView {
    const view = this.adapter.inspect(record);

    if (
      !view.id ||
      !view.residentId ||
      !Number.isFinite(
        Date.parse(view.expiresAt)
      )
    ) {
      throw new ConsentLifecycleError(
        "INVALID_CONSENT",
        "Invalid consent lifecycle metadata."
      );
    }

    return view;
  }

  /**
   * Create a new active consent record.
   *
   * The repository is responsible for preventing
   * concurrent duplicate active consent.
   */
  async createConsent(
    input: unknown,
    actorId: string
  ): Promise<ConsentRecord> {
    const record = this.parse(input);
    const view = this.inspect(record);
    const now = this.now();

    if (
      view.status !== "ACTIVE" ||
      view.revokedAt !== null ||
      Date.parse(view.expiresAt) <=
        Date.parse(now)
    ) {
      throw new ConsentLifecycleError(
        "INVALID_CONSENT",
        "New consent must be active and unexpired."
      );
    }

    return this.repository.transaction(
      async (tx) => {
        const inserted =
          await tx.insertIfNoActiveConflict(
            record,
            now
          );

        if (!inserted) {
          throw new ConsentLifecycleError(
            "DUPLICATE_ACTIVE_CONSENT",
            "Conflicting active consent already exists."
          );
        }

        await tx.appendAudit({
          consentId: view.id,
          residentId: view.residentId,
          action: "CONSENT_CREATED",
          occurredAt: now,
          actorId
        });

        return record;
      }
    );
  }

  /**
   * Retrieve a single resident-owned consent record.
   */
  async getConsent(
    consentId: string,
    residentId: string
  ): Promise<ConsentRecord | null> {
    return this.repository.transaction(
      async (tx) => {
        const record =
          await tx.findByIdForUpdate(
            consentId
          );

        if (!record) {
          return null;
        }

        const validated = this.parse(record);
        const view = this.inspect(validated);

        if (view.residentId !== residentId) {
          throw new ConsentLifecycleError(
            "RESIDENT_MISMATCH",
            "Consent does not belong to resident."
          );
        }

        return validated;
      }
    );
  }

  /**
   * Retrieve consent history belonging to a resident.
   */
  async getResidentConsents(
    residentId: string
  ): Promise<ConsentRecord[]> {
    return this.repository.transaction(
      async (tx) => {
        const records =
          await tx.findByResident(residentId);

        return records.map((record) => {
          const validated = this.parse(record);
          const view = this.inspect(validated);

          if (view.residentId !== residentId) {
            throw new ConsentLifecycleError(
              "RESIDENT_MISMATCH",
              "Repository returned another resident's consent."
            );
          }

          return validated;
        });
      }
    );
  }

  /**
   * Revoke active resident consent.
   *
   * Revocation is idempotent.
   * Already revoked or expired records are not
   * reactivated or modified.
   */
  async revokeConsent(
    command: RevokeConsentCommand
  ): Promise<ConsentRecord> {
    if (
      !command.actorId.trim() ||
      !command.reason.trim()
    ) {
      throw new ConsentLifecycleError(
        "INVALID_TRANSITION",
        "Actor and revocation reason are required."
      );
    }

    return this.repository.transaction(
      async (tx) => {
        const existing =
          await tx.findByIdForUpdate(
            command.consentId
          );

        if (!existing) {
          throw new ConsentLifecycleError(
            "CONSENT_NOT_FOUND",
            "Consent record not found."
          );
        }

        const record = this.parse(existing);
        const before = this.inspect(record);

        if (
          before.residentId !==
          command.residentId
        ) {
          throw new ConsentLifecycleError(
            "RESIDENT_MISMATCH",
            "Resident ownership validation failed."
          );
        }

        if (
          before.status !== "ACTIVE"
        ) {
          return record;
        }

        const now = this.now();

        const expired =
          Date.parse(before.expiresAt) <=
          Date.parse(now);

        const updated = this.parse(
          expired
            ? this.adapter.expire(record, now)
            : this.adapter.revoke(record, now)
        );

        const after = this.inspect(updated);

        if (
          after.id !== before.id ||
          after.residentId !==
            before.residentId ||
          after.status !==
            (expired ? "EXPIRED" : "REVOKED")
        ) {
          throw new ConsentLifecycleError(
            "INVALID_TRANSITION",
            "Adapter produced an invalid transition."
          );
        }

        await tx.replace(updated);

        await tx.appendAudit({
          consentId: after.id,
          residentId: after.residentId,
          action: expired
            ? "CONSENT_EXPIRED"
            : "CONSENT_REVOKED",
          occurredAt: now,
          actorId: command.actorId,
          reason: expired
            ? "Consent reached its expiration."
            : command.reason
        });

        return updated;
      }
    );
  }

  /**
   * Transition an outdated active consent
   * into the EXPIRED state.
   *
   * Designed for scheduled workers and
   * expiration-processing jobs.
   */
  async expireConsent(
    command: ExpireConsentCommand
  ): Promise<ConsentRecord | null> {
    return this.repository.transaction(
      async (tx) => {
        const existing =
          await tx.findByIdForUpdate(
            command.consentId
          );

        if (!existing) {
          return null;
        }

        const record = this.parse(existing);
        const before = this.inspect(record);
        const now = this.now();

        if (
          before.status !== "ACTIVE" ||
          Date.parse(before.expiresAt) >
            Date.parse(now)
        ) {
          return record;
        }

        const updated = this.parse(
          this.adapter.expire(record, now)
        );

        const after = this.inspect(updated);

        if (
          after.id !== before.id ||
          after.residentId !==
            before.residentId ||
          after.status !== "EXPIRED"
        ) {
          throw new ConsentLifecycleError(
            "INVALID_TRANSITION",
            "Expiration transition failed validation."
          );
        }

        await tx.replace(updated);

        await tx.appendAudit({
          consentId: after.id,
          residentId: after.residentId,
          action: "CONSENT_EXPIRED",
          occurredAt: now,
          actorId: command.actorId,
          reason: "Consent expiration reached."
        });

        return updated;
      }
    );
  }

  /**
   * Check lifecycle eligibility before
   * delegating to the consent policy evaluator.
   *
   * The supplied evaluator should be connected
   * to File 1's evaluateResidentConsent function.
   */
  async authorizeConsent<T>(
    consentId: string,
    request: unknown,
    evaluator: (
      record: ConsentRecord,
      request: unknown
    ) => T
  ): Promise<ConsentAuthorizationResult<T>> {
    return this.repository.transaction(
      async (tx) => {
        const existing =
          await tx.findByIdForUpdate(
            consentId
          );

        if (!existing) {
          return {
            outcome: "DENY",
            reason: "CONSENT_NOT_FOUND"
          };
        }

        const record = this.parse(existing);
        const view = this.inspect(record);
        const now = this.now();

        if (view.status !== "ACTIVE") {
          return {
            outcome: "DENY",
            reason: "CONSENT_INACTIVE"
          };
        }

        if (
          Date.parse(view.expiresAt) <=
          Date.parse(now)
        ) {
          return {
            outcome: "DENY",
            reason: "CONSENT_EXPIRED"
          };
        }

        return {
          outcome: "EVALUATED",
          result: evaluator(record, request)
        };
      }
    );
  }
}

export default ConsentLifecycleService;
