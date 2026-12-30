import type {
  ResidentIdentityRecord,
  ResidentIdentityStatus,
} from "./resident-identity.js";

export type ResidentIdentityAuditAction =
  | "IDENTITY_CREATED"
  | "IDENTITY_DISABLED"
  | "IDENTITY_REVOKED";

export interface ResidentIdentityAuditEvent {
  identityId: string;
  residentId: string;
  action: ResidentIdentityAuditAction;
  occurredAt: string;
  actorId: string;
  reason?: string;
}

export interface CreateResidentIdentityInput {
  residentId: string;
  issuer: string;
  subject: string;
  actorId: string;
  reason?: string;
}

export interface IdentityManagementTransaction {
  findByIssuerSubjectForUpdate(
    issuer: string,
    subject: string,
  ): Promise<ResidentIdentityRecord | null>;

  findByIdentityIdForUpdate(
    identityId: string,
  ): Promise<ResidentIdentityRecord | null>;

  createIdentity(input: {
    residentId: string;
    issuer: string;
    subject: string;
  }): Promise<ResidentIdentityRecord | null>;

  updateStatus(
    identityId: string,
    status: ResidentIdentityStatus,
    occurredAt: string,
  ): Promise<void>;

  appendAudit(
    event: ResidentIdentityAuditEvent,
  ): Promise<void>;
}

export interface ResidentIdentityManagementRepository {
  transaction<T>(
    operation: (
      transaction: IdentityManagementTransaction,
    ) => Promise<T>,
  ): Promise<T>;
}

export type IdentityManagementResult =
  | {
      success: true;
      identity: ResidentIdentityRecord;
    }
  | {
      success: false;
      reason:
        | "INVALID_IDENTITY_ID"
        | "INVALID_RESIDENT_ID"
        | "INVALID_ISSUER"
        | "INVALID_SUBJECT"
        | "INVALID_ACTOR_ID"
        | "INVALID_REASON"
        | "IDENTITY_ALREADY_EXISTS"
        | "IDENTITY_NOT_FOUND"
        | "IDENTITY_ALREADY_DISABLED"
        | "IDENTITY_ALREADY_REVOKED"
        | "IDENTITY_STATUS_INVALID";
    };

export class ResidentIdentityManagementService {
  constructor(
    private readonly repository: ResidentIdentityManagementRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (
      !repository ||
      typeof repository.transaction !== "function"
    ) {
      throw new Error(
        "A valid resident identity management repository is required",
      );
    }

    if (typeof clock !== "function") {
      throw new Error("A valid clock function is required");
    }
  }

  async create(
    input: CreateResidentIdentityInput,
  ): Promise<IdentityManagementResult> {
    if (
      !input ||
      typeof input.residentId !== "string" ||
      !input.residentId.trim()
    ) {
      return { success: false, reason: "INVALID_RESIDENT_ID" };
    }

    if (
      typeof input.issuer !== "string" ||
      !input.issuer.trim()
    ) {
      return { success: false, reason: "INVALID_ISSUER" };
    }

    if (
      typeof input.subject !== "string" ||
      !input.subject.trim()
    ) {
      return { success: false, reason: "INVALID_SUBJECT" };
    }

    if (
      typeof input.actorId !== "string" ||
      !input.actorId.trim()
    ) {
      return { success: false, reason: "INVALID_ACTOR_ID" };
    }

    if (
      input.reason !== undefined &&
      (typeof input.reason !== "string" ||
        !input.reason.trim())
    ) {
      return { success: false, reason: "INVALID_REASON" };
    }

    return this.repository.transaction(async (transaction) => {
      const existing =
        await transaction.findByIssuerSubjectForUpdate(
          input.issuer,
          input.subject,
        );

      if (existing) {
        return {
          success: false,
          reason: "IDENTITY_ALREADY_EXISTS",
        };
      }

      const identity = await transaction.createIdentity({
        residentId: input.residentId,
        issuer: input.issuer,
        subject: input.subject,
      });

      if (!identity) {
        return {
          success: false,
          reason: "IDENTITY_ALREADY_EXISTS",
        };
      }

      const occurredAt = this.clock().toISOString();

      await transaction.appendAudit({
        identityId: identity.identityId,
        residentId: identity.residentId,
        action: "IDENTITY_CREATED",
        occurredAt,
        actorId: input.actorId,
        ...(input.reason !== undefined
          ? { reason: input.reason.trim() }
          : {}),
      });

      return {
        success: true,
        identity,
      };
    });
  }

  async disable(
    identityId: string,
    actorId: string,
    reason?: string,
  ): Promise<IdentityManagementResult> {
    return this.changeStatus(
      identityId,
      actorId,
      "DISABLED",
      reason,
    );
  }

  async revoke(
    identityId: string,
    actorId: string,
    reason?: string,
  ): Promise<IdentityManagementResult> {
    return this.changeStatus(
      identityId,
      actorId,
      "REVOKED",
      reason,
    );
  }

  private async changeStatus(
    identityId: string,
    actorId: string,
    targetStatus: "DISABLED" | "REVOKED",
    reason?: string,
  ): Promise<IdentityManagementResult> {
    if (
      typeof identityId !== "string" ||
      !identityId.trim()
    ) {
      return {
        success: false,
        reason: "INVALID_IDENTITY_ID",
      };
    }

    if (
      typeof actorId !== "string" ||
      !actorId.trim()
    ) {
      return {
        success: false,
        reason: "INVALID_ACTOR_ID",
      };
    }

    if (
      reason !== undefined &&
      (typeof reason !== "string" || !reason.trim())
    ) {
      return {
        success: false,
        reason: "INVALID_REASON",
      };
    }

    return this.repository.transaction(async (transaction) => {
      const identity =
        await transaction.findByIdentityIdForUpdate(identityId);

      if (!identity) {
        return {
          success: false,
          reason: "IDENTITY_NOT_FOUND",
        };
      }

      if (identity.status === "REVOKED") {
        return {
          success: false,
          reason: "IDENTITY_ALREADY_REVOKED",
        };
      }

      if (targetStatus === "DISABLED") {
        if (identity.status === "DISABLED") {
          return {
            success: false,
            reason: "IDENTITY_ALREADY_DISABLED",
          };
        }

        if (identity.status !== "ACTIVE") {
          return {
            success: false,
            reason: "IDENTITY_STATUS_INVALID",
          };
        }
      } else if (
        identity.status !== "ACTIVE" &&
        identity.status !== "DISABLED"
      ) {
        return {
          success: false,
          reason: "IDENTITY_STATUS_INVALID",
        };
      }

      const occurredAt = this.clock().toISOString();

      await transaction.updateStatus(
        identity.identityId,
        targetStatus,
        occurredAt,
      );

      const action: ResidentIdentityAuditAction =
        targetStatus === "DISABLED"
          ? "IDENTITY_DISABLED"
          : "IDENTITY_REVOKED";

      await transaction.appendAudit({
        identityId: identity.identityId,
        residentId: identity.residentId,
        action,
        occurredAt,
        actorId,
        ...(reason !== undefined
          ? { reason: reason.trim() }
          : {}),
      });

      return {
        success: true,
        identity: {
          ...identity,
          status: targetStatus,
        },
      };
    });
  }
}
