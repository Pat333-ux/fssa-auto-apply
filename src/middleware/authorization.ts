
import type {
  AuthenticatedPrincipal,
  AuthenticationRole
} from "./authentication.js";

export type AuthorizationAction =
  | "ACTION_READ"
  | "ACTION_CREATE"
  | "ACTION_UPDATE"
  | "ACTION_COMPLETE"
  | "ACTION_DISMISS"
  | "ACTION_APPROVE"
  | "AUDIT_READ"
  | "AUDIT_VERIFY"
  | "ADMIN_MANAGE";

export type ResourceType =
  | "RESIDENT_ACTION"
  | "RESIDENT_CASE"
  | "AUDIT_EVENT"
  | "SYSTEM";

export interface AuthorizationResource {
  type: ResourceType;
  id?: string;
  residentReference?: string;
  caseReference?: string;
  ownerSubject?: string;
}

export interface AuthorizationRequest {
  principal?: AuthenticatedPrincipal;
  action: AuthorizationAction;
  resource: AuthorizationResource;
  requestId?: string;
}

export interface AuthorizationDecision {
  allowed: boolean;
  statusCode: 200 | 401 | 403;
  code:
    | "AUTHORIZED"
    | "AUTHENTICATION_REQUIRED"
    | "ROLE_NOT_PERMITTED"
    | "RESOURCE_ACCESS_DENIED"
    | "POLICY_DENIED";
  reason: string;
  requestId?: string;
}

export interface AuthorizationPolicy {
  action: AuthorizationAction;
  roles: readonly string[];
  resourceTypes: readonly ResourceType[];
}

export interface ResidentOwnershipResolver {
  canAccessResident(
    principal: AuthenticatedPrincipal,
    residentReference: string
  ): Promise<boolean>;
}

export interface AuthorizationConfig {
  policies?: readonly AuthorizationPolicy[];
  ownershipResolver?: ResidentOwnershipResolver;
  allowAdministratorOverride?: boolean;
}

const DEFAULT_POLICIES: readonly AuthorizationPolicy[] = [
  {
    action: "ACTION_READ",
    roles: ["RESIDENT", "CASEWORKER", "OPERATOR", "ADMINISTRATOR"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "ACTION_CREATE",
    roles: ["RESIDENT", "CASEWORKER", "OPERATOR"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "ACTION_UPDATE",
    roles: ["RESIDENT", "CASEWORKER", "OPERATOR"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "ACTION_COMPLETE",
    roles: ["RESIDENT", "CASEWORKER"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "ACTION_DISMISS",
    roles: ["RESIDENT", "CASEWORKER"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "ACTION_APPROVE",
    roles: ["OPERATOR", "ADMINISTRATOR"],
    resourceTypes: ["RESIDENT_ACTION"]
  },
  {
    action: "AUDIT_READ",
    roles: ["OPERATOR", "ADMINISTRATOR"],
    resourceTypes: ["AUDIT_EVENT"]
  },
  {
    action: "AUDIT_VERIFY",
    roles: ["OPERATOR", "ADMINISTRATOR"],
    resourceTypes: ["AUDIT_EVENT"]
  },
  {
    action: "ADMIN_MANAGE",
    roles: ["ADMINISTRATOR"],
    resourceTypes: ["SYSTEM"]
  }
];

export class AuthorizationMiddleware {
  private readonly policies: readonly AuthorizationPolicy[];
  private readonly ownershipResolver?: ResidentOwnershipResolver;
  private readonly allowAdministratorOverride: boolean;

  constructor(config: AuthorizationConfig = {}) {
    this.policies = config.policies ?? DEFAULT_POLICIES;
    this.ownershipResolver = config.ownershipResolver;
    this.allowAdministratorOverride =
      config.allowAdministratorOverride ?? false;
  }

  async authorize(
    request: AuthorizationRequest
  ): Promise<AuthorizationDecision> {
    const { principal, action, resource, requestId } = request;

    if (!principal || !principal.subject || !principal.roles?.length) {
      return this.deny(
        401,
        "AUTHENTICATION_REQUIRED",
        "A verified authenticated identity is required.",
        requestId
      );
    }

    if (!resource?.type || !action) {
      return this.deny(
        403,
        "POLICY_DENIED",
        "The authorization request is incomplete.",
        requestId
      );
    }

    const policy = this.policies.find(
      candidate =>
        candidate.action === action &&
        candidate.resourceTypes.includes(resource.type)
    );

    if (!policy) {
      return this.deny(
        403,
        "POLICY_DENIED",
        "No authorization policy permits this operation.",
        requestId
      );
    }

    const hasRequiredRole = principal.roles.some((role: AuthenticationRole) =>
      policy.roles.includes(role)
    );

    if (!hasRequiredRole) {
      return this.deny(
        403,
        "ROLE_NOT_PERMITTED",
        "The authenticated identity does not have a permitted role.",
        requestId
      );
    }

    if (
      principal.roles.includes("ADMINISTRATOR") &&
      this.allowAdministratorOverride &&
      policy.roles.includes("ADMINISTRATOR")
    ) {
      return this.allow(requestId);
    }

    const isResident = principal.roles.includes("RESIDENT");

    if (isResident) {
      const ownershipAllowed = await this.verifyResidentOwnership(
        principal,
        resource
      );

      if (!ownershipAllowed) {
        return this.deny(
          403,
          "RESOURCE_ACCESS_DENIED",
          "The resident is not authorized to access this resource.",
          requestId
        );
      }
    }

    if (
      resource.ownerSubject &&
      resource.ownerSubject !== principal.subject &&
      !principal.roles.some((role: AuthenticationRole) =>
        ["CASEWORKER", "OPERATOR", "ADMINISTRATOR"].includes(role)
      )
    ) {
      return this.deny(
        403,
        "RESOURCE_ACCESS_DENIED",
        "The requested resource belongs to another identity.",
        requestId
      );
    }

    return this.allow(requestId);
  }

  private async verifyResidentOwnership(
    principal: AuthenticatedPrincipal,
    resource: AuthorizationResource
  ): Promise<boolean> {
    if (
      resource.ownerSubject &&
      resource.ownerSubject === principal.subject
    ) {
      return true;
    }

    if (
      !resource.residentReference ||
      !this.ownershipResolver
    ) {
      return false;
    }

    return this.ownershipResolver.canAccessResident(
      principal,
      resource.residentReference
    );
  }

  private allow(requestId?: string): AuthorizationDecision {
    return {
      allowed: true,
      statusCode: 200,
      code: "AUTHORIZED",
      reason: "Authorization policy satisfied.",
      requestId
    };
  }

  private deny(
    statusCode: 401 | 403,
    code: AuthorizationDecision["code"],
    reason: string,
    requestId?: string
  ): AuthorizationDecision {
    return {
      allowed: false,
      statusCode,
      code,
      reason,
      requestId
    };
  }
}
