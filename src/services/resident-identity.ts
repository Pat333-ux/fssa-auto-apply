export type ResidentIdentityStatus =
  | "ACTIVE"
  | "DISABLED"
  | "REVOKED";

export interface ResidentIdentityRecord {
  identityId: string;
  residentId: string;
  issuer: string;
  subject: string;
  status: ResidentIdentityStatus;
}

export interface ResidentIdentityRepository {
  findByIssuerSubject(
    issuer: string,
    subject: string
  ): Promise<ResidentIdentityRecord | null>;
}

export type IdentityResolutionResult =
  | {
      resolved: true;
      identityId: string;
      residentId: string;
    }
  | {
      resolved: false;
      reason:
        | "INVALID_ISSUER"
        | "INVALID_SUBJECT"
        | "IDENTITY_NOT_FOUND"
        | "IDENTITY_DISABLED"
        | "IDENTITY_REVOKED"
        | "IDENTITY_STATUS_INVALID";
    };

export class ResidentIdentityService {
  constructor(
    private readonly repository: ResidentIdentityRepository
  ) {
    if (
      !repository ||
      typeof repository.findByIssuerSubject !== "function"
    ) {
      throw new Error(
        "A valid resident identity repository is required"
      );
    }
  }

  async resolve(
    issuer: string,
    subject: string
  ): Promise<IdentityResolutionResult> {
    if (typeof issuer !== "string" || !issuer.trim()) {
      return {
        resolved: false,
        reason: "INVALID_ISSUER"
      };
    }

    if (typeof subject !== "string" || !subject.trim()) {
      return {
        resolved: false,
        reason: "INVALID_SUBJECT"
      };
    }

    const identity = await this.repository.findByIssuerSubject(
      issuer,
      subject
    );

    if (!identity) {
      return {
        resolved: false,
        reason: "IDENTITY_NOT_FOUND"
      };
    }

    if (identity.status === "DISABLED") {
      return {
        resolved: false,
        reason: "IDENTITY_DISABLED"
      };
    }

    if (identity.status === "REVOKED") {
      return {
        resolved: false,
        reason: "IDENTITY_REVOKED"
      };
    }

    if (identity.status !== "ACTIVE") {
      return {
        resolved: false,
        reason: "IDENTITY_STATUS_INVALID"
      };
    }

    if (
      typeof identity.identityId !== "string" ||
      !identity.identityId.trim() ||
      typeof identity.residentId !== "string" ||
      !identity.residentId.trim()
    ) {
      return {
        resolved: false,
        reason: "IDENTITY_STATUS_INVALID"
      };
    }

    return {
      resolved: true,
      identityId: identity.identityId,
      residentId: identity.residentId
    };
  }
}
