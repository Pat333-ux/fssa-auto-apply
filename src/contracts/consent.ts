/**
 * BEAST System 3.0
 * FSSA Auto Apply — Civic Governance &
 * Public Benefits Administration Engine
 *
 * Phase 8 — Resident Protection and
 * Administrative Resilience
 *
 * File: src/contracts/consent.ts
 *
 * Organization:
 * New World Order Health and Wellbeing
 * Ministries DAO, LLC
 *
 * Purpose:
 * Establish standardized, purpose-limited consent
 * contracts for resident information coordination.
 *
 * IMPORTANT:
 * This contract does not independently authorize
 * external government access, information disclosure,
 * or legally regulated data processing.
 */

import { z } from "zod";

/**
 * Current contract version.
 *
 * Versioning allows future services to identify
 * the validation rules used when consent was issued.
 */
export const CONSENT_CONTRACT_VERSION =
  "1.0.0" as const;

/**
 * Supported public-benefit coordination programs.
 *
 * These identifiers represent intended coordination
 * categories, not official government authorization.
 */
export const BenefitProgramSchema = z.enum([
  "SNAP",
  "MEDICAID",
  "TANF",
  "CCDF",
  "LIHEAP",
  "GENERAL_SERVICES",
]);

export type BenefitProgram =
  z.infer<typeof BenefitProgramSchema>;

/**
 * Permitted consent purposes.
 *
 * Each consent record must identify the reason
 * for which access is requested.
 */
export const ConsentPurposeSchema = z.enum([
  "APPLICATION_COORDINATION",
  "DOCUMENT_COORDINATION",
  "DEADLINE_MONITORING",
  "REDETERMINATION_SUPPORT",
  "APPEAL_COORDINATION",
  "CASE_MANAGEMENT",
  "RESIDENT_SUPPORT",
  "AUTHORIZED_INTEGRATION",
]);

export type ConsentPurpose =
  z.infer<typeof ConsentPurposeSchema>;

/**
 * Granular permissions.
 *
 * Permissions are deliberately separated so that
 * read authorization does not automatically grant
 * modification or sharing authorization.
 */
export const ConsentPermissionSchema = z.enum([
  "READ_APPLICATION_STATUS",
  "READ_OBLIGATIONS",
  "READ_DEADLINES",
  "READ_DOCUMENT_METADATA",
  "UPDATE_COORDINATION_RECORDS",
  "CREATE_COORDINATION_RECORDS",
  "RECEIVE_NOTIFICATIONS",
  "SHARE_WITH_AUTHORIZED_SERVICE",
]);

export type ConsentPermission =
  z.infer<typeof ConsentPermissionSchema>;

/**
 * Supported BEAST service recipients.
 *
 * These are logical service identifiers only.
 * Inclusion here does not establish that a service
 * is deployed, connected, or externally authorized.
 */
export const ConsentRecipientSchema = z.enum([
  "FSSA_AUTO_APPLY",
  "UNIFIED_RESIDENT_SERVICES",
  "PUBLIC_BENEFITS_MODERNIZATION",
  "FAMILY_STABILITY_PREVENTION",
  "PERFORMANCE_ACCOUNTABILITY",
  "BEAST_INTEGRATION_GATEWAY",
]);

export type ConsentRecipient =
  z.infer<typeof ConsentRecipientSchema>;

/**
 * Consent lifecycle states.
 */
export const ConsentStatusSchema = z.enum([
  "ACTIVE",
  "REVOKED",
  "EXPIRED",
]);

export type ConsentStatus =
  z.infer<typeof ConsentStatusSchema>;

/**
 * Timestamp format.
 *
 * Require an explicit timezone offset so that
 * expiration checks remain unambiguous.
 */
export const ConsentTimestampSchema = z
  .string()
  .datetime({ offset: true });

/**
 * Unique identifier format.
 *
 * UUIDs avoid embedding resident information
 * into identifiers.
 */
export const ConsentIdentifierSchema =
  z.string().uuid();

/**
 * Consent scope.
 *
 * Every consent must define:
 * - One or more benefit coordination categories
 * - One or more specific permissions
 * - Exactly one intended recipient
 *
 * A single recipient reduces accidental
 * cross-service authorization.
 */
export const ConsentScopeSchema = z
  .object({
    programs: z
      .array(BenefitProgramSchema)
      .min(1)
      .max(10),

    permissions: z
      .array(ConsentPermissionSchema)
      .min(1)
      .max(20),

    recipient: ConsentRecipientSchema,
  })
  .strict()
  .superRefine((scope, context) => {
    if (
      new Set(scope.programs).size !==
      scope.programs.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["programs"],
        message:
          "Duplicate benefit programs are not permitted.",
      });
    }

    if (
      new Set(scope.permissions).size !==
      scope.permissions.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["permissions"],
        message:
          "Duplicate permissions are not permitted.",
      });
    }
  });

export type ConsentScope =
  z.infer<typeof ConsentScopeSchema>;

/**
 * Core resident consent record.
 *
 * This schema contains authorization metadata,
 * not resident benefit documents, credentials,
 * medical records, or identity documents.
 *
 * Status expiration and revocation must be
 * enforced by the service and persistence layers.
 */
export const ResidentConsentSchema = z
  .object({
    consentId: ConsentIdentifierSchema,

    residentId: ConsentIdentifierSchema,

    contractVersion: z.literal(
      CONSENT_CONTRACT_VERSION,
    ),

    purpose: ConsentPurposeSchema,

    scope: ConsentScopeSchema,

    status: ConsentStatusSchema,

    issuedAt: ConsentTimestampSchema,

    expiresAt: ConsentTimestampSchema,

    revokedAt: ConsentTimestampSchema.optional(),

    createdAt: ConsentTimestampSchema,

    updatedAt: ConsentTimestampSchema,
  })
  .strict()
  .superRefine((consent, context) => {
    const issued = Date.parse(consent.issuedAt);
    const expires = Date.parse(consent.expiresAt);
    const created = Date.parse(consent.createdAt);
    const updated = Date.parse(consent.updatedAt);

    if (expires <= issued) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiresAt"],
        message:
          "Consent expiration must be after issuance.",
      });
    }

    if (updated < created) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["updatedAt"],
        message:
          "Updated timestamp cannot precede creation.",
      });
    }

    if (consent.status === "REVOKED") {
      if (!consent.revokedAt) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["revokedAt"],
          message:
            "Revoked consent requires a revocation timestamp.",
        });
      } else {
        const revoked = Date.parse(
          consent.revokedAt,
        );

        if (revoked < issued || revoked > updated) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["revokedAt"],
            message:
              "Revocation must occur between issuance and the last update.",
          });
        }
      }
    } else if (consent.revokedAt !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["revokedAt"],
        message:
          "Only revoked consent may contain a revocation timestamp.",
      });
    }
  });

export type ResidentConsent =
  z.infer<typeof ResidentConsentSchema>;

/**
 * Input contract for issuing new consent.
 *
 * Server-controlled values such as consentId,
 * status and audit timestamps must not be
 * supplied by an untrusted client.
 *
 * The authenticated service must derive resident
 * ownership from its trusted authorization context.
 */
export const CreateResidentConsentSchema = z
  .object({
    purpose: ConsentPurposeSchema,

    scope: ConsentScopeSchema,

    expiresAt: ConsentTimestampSchema,
  })
  .strict();

export type CreateResidentConsent =
  z.infer<typeof CreateResidentConsentSchema>;

/**
 * Input contract for resident-initiated revocation.
 *
 * The authenticated resident must be resolved
 * separately by the service layer.
 */
export const RevokeResidentConsentSchema = z
  .object({
    consentId: ConsentIdentifierSchema,

    reasonCode: z
      .enum([
        "RESIDENT_REQUEST",
        "AUTHORIZATION_WITHDRAWN",
        "CONSENT_REPLACED",
        "ADMINISTRATIVE_CORRECTION",
      ])
      .default("RESIDENT_REQUEST"),
  })
  .strict();

export type RevokeResidentConsent =
  z.infer<typeof RevokeResidentConsentSchema>;

/**
 * Consent verification request.
 *
 * A service must match all requested dimensions.
 * The residentId and recipient must originate from
 * trusted authentication or service identity.
 */
export const ConsentVerificationSchema = z
  .object({
    residentId: ConsentIdentifierSchema,

    consentId: ConsentIdentifierSchema,

    purpose: ConsentPurposeSchema,

    program: BenefitProgramSchema,

    permission: ConsentPermissionSchema,

    recipient: ConsentRecipientSchema,

    evaluatedAt: ConsentTimestampSchema,
  })
  .strict();

export type ConsentVerification =
  z.infer<typeof ConsentVerificationSchema>;

/**
 * Standard verification outcome.
 *
 * Denial is the default whenever authorization
 * cannot be positively established.
 */
export const ConsentDecisionSchema = z.enum([
  "ALLOW",
  "DENY",
]);

export type ConsentDecision =
  z.infer<typeof ConsentDecisionSchema>;

export const ConsentDecisionReasonSchema = z.enum([
  "CONSENT_VALID",
  "CONSENT_NOT_FOUND",
  "CONSENT_INACTIVE",
  "CONSENT_EXPIRED",
  "CONSENT_REVOKED",
  "CONSENT_NOT_YET_VALID",
  "RESIDENT_MISMATCH",
  "PURPOSE_MISMATCH",
  "PROGRAM_NOT_AUTHORIZED",
  "PERMISSION_NOT_AUTHORIZED",
  "RECIPIENT_NOT_AUTHORIZED",
  "INVALID_CONSENT_RECORD",
]);

export type ConsentDecisionReason =
  z.infer<typeof ConsentDecisionReasonSchema>;

/**
 * Machine-readable verification result.
 *
 * A positive result should only be generated
 * after trusted identity and all relevant
 * authorization conditions have been verified.
 */
export const ConsentVerificationResultSchema = z
  .object({
    decision: ConsentDecisionSchema,

    reason: ConsentDecisionReasonSchema,

    consentId:
      ConsentIdentifierSchema.optional(),

    evaluatedAt: ConsentTimestampSchema,
  })
  .strict()
  .superRefine((result, context) => {
    if (
      result.decision === "ALLOW" &&
      result.reason !== "CONSENT_VALID"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message:
          "Allowed consent must have a valid consent reason.",
      });
    }

    if (
      result.decision === "DENY" &&
      result.reason === "CONSENT_VALID"
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message:
          "Denied consent cannot use the valid consent reason.",
      });
    }

    if (
      result.decision === "ALLOW" &&
      !result.consentId
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["consentId"],
        message:
          "Allowed consent requires a consent identifier.",
      });
    }
  });

export type ConsentVerificationResult =
  z.infer<typeof ConsentVerificationResultSchema>;

/**
 * Internal helper for creating a validated
 * verification response.
 */
function createVerificationResult(
  decision: ConsentDecision,
  reason: ConsentDecisionReason,
  evaluatedAt: string,
  consentId?: string,
): ConsentVerificationResult {
  return ConsentVerificationResultSchema.parse({
    decision,
    reason,
    evaluatedAt,
    ...(consentId ? { consentId } : {}),
  });
}

/**
 * Evaluate a consent record against a specific
 * access request.
 *
 * SECURITY REQUIREMENTS:
 *
 * - Invoke only after trusted authentication.
 * - Never trust resident or recipient identifiers
 *   directly supplied by an untrusted caller.
 * - Load consent from authoritative persistence.
 * - Fail closed when the record is invalid.
 * - Enforce revocation immediately at the
 *   authoritative authorization boundary.
 * - Recheck authorization when required for
 *   longer-running or asynchronous operations.
 *
 * This function evaluates contract metadata only.
 * It is not a substitute for authentication,
 * database ownership enforcement, or legal review.
 */
export function evaluateResidentConsent(
  consentInput: unknown,
  verificationInput: unknown,
): ConsentVerificationResult {
  const request =
    ConsentVerificationSchema.parse(
      verificationInput,
    );

  const parsedConsent =
    ResidentConsentSchema.safeParse(
      consentInput,
    );

  const deny = (
    reason: ConsentDecisionReason,
  ): ConsentVerificationResult =>
    createVerificationResult(
      "DENY",
      reason,
      request.evaluatedAt,
      parsedConsent.success
        ? parsedConsent.data.consentId
        : undefined,
    );

  if (!parsedConsent.success) {
    return deny("INVALID_CONSENT_RECORD");
  }

  const consent = parsedConsent.data;

  const evaluatedAt = Date.parse(
    request.evaluatedAt,
  );

  const issuedAt = Date.parse(consent.issuedAt);

  const expiresAt = Date.parse(
    consent.expiresAt,
  );

  /**
   * Check resident ownership first.
   *
   * Authorization must never be transferable
   * between resident identifiers.
   */
  if (
    consent.residentId !== request.residentId
  ) {
    return deny("RESIDENT_MISMATCH");
  }

  /**
   * Explicit revocation takes precedence.
   */
  if (consent.status === "REVOKED") {
    return deny("CONSENT_REVOKED");
  }

  /**
   * Expired consent is denied even if its
   * persisted status was not yet updated.
   */
  if (
    consent.status === "EXPIRED" ||
    evaluatedAt >= expiresAt
  ) {
    return deny("CONSENT_EXPIRED");
  }

  /**
   * Any future non-active state must fail closed.
   */
  if (consent.status !== "ACTIVE") {
    return deny("CONSENT_INACTIVE");
  }

  /**
   * Prevent authorization before issuance.
   */
  if (evaluatedAt < issuedAt) {
    return deny("CONSENT_NOT_YET_VALID");
  }

  /**
   * Require exact purpose matching.
   */
  if (consent.purpose !== request.purpose) {
    return deny("PURPOSE_MISMATCH");
  }

  /**
   * Verify authorized benefit program.
   */
  if (
    !consent.scope.programs.includes(
      request.program,
    )
  ) {
    return deny("PROGRAM_NOT_AUTHORIZED");
  }

  /**
   * Verify the precise requested permission.
   */
  if (
    !consent.scope.permissions.includes(
      request.permission,
    )
  ) {
    return deny("PERMISSION_NOT_AUTHORIZED");
  }

  /**
   * Prevent unauthorized recipient access.
   */
  if (
    consent.scope.recipient !==
    request.recipient
  ) {
    return deny("RECIPIENT_NOT_AUTHORIZED");
  }

  /**
   * All contract-level checks have passed.
   */
  return createVerificationResult(
    "ALLOW",
    "CONSENT_VALID",
    request.evaluatedAt,
    consent.consentId,
  );
}

/**
 * Consent contract metadata.
 *
 * Future BEAST services can reference these
 * identifiers without duplicating version
 * and policy definitions.
 */
export const CONSENT_CONTRACT_METADATA = {
  name: "BEAST Resident Consent Contract",

  version: CONSENT_CONTRACT_VERSION,

  platform: "BEAST System 3.0",

  phase: 8,

  engine: "FSSA Auto Apply",

  classification:
    "Resident Protection and Administrative Resilience",

  authorizationPolicy: "DENY_BY_DEFAULT",

  purposeLimitation: true,

  granularPermissions: true,

  recipientRestriction: true,

  revocationSupported: true,

  expirationRequired: true,

  externalGovernmentAuthority: false,

  eligibilityDeterminationAuthority: false,

  containsResidentDocuments: false,
} as const;
