/**
 * BEAST 3.0 — Authorization Middleware
 *
 * Responsibilities:
 * - Deny access by default.
 * - Enforce permission-level role checks.
 * - Enforce resource-level access checks.
 * - Restrict residents to their own records.
 * - Require explicit authorization for caseworker and operator access.
 * - Prevent SYSTEM from receiving unrestricted access.
 *
 * Authentication must run before this module.
 */

import type { AuthenticatedPrincipal } from "./authentication";

export type AuthorizationRole =
  | "RESIDENT"
  | "CASEWORKER"
  | "OPERATOR"
  | "ADMINISTRATOR"
  | "SYSTEM";

export type AuthorizationPermission =
  | "application:read"
  | "application:create"
  | "application:update"
  | "application:submit"
  | "action:read"
  | "action:create"
  | "action:update"
  | "action:complete"
  | "action:dismiss"
  | "action:approve"
  | "audit:read"
  | "case:read"
  | "case:update"
  | "agency-notice:read"
  | "agency-notice:create"
  | "obligation:read"
  | "obligation:update"
  | "system:process-event"
  | "system:manage";

export interface AuthorizationResource {
  /**
   * Stable identifier for the protected resource.
   */
  resourceId: string;

  /**
   * Resource category, such as APPLICATION, ACTION, or CASE.
   */
  resourceType: string;

  /**
   * Resident reference associated with the resource.
   * This is an internal reference, not a resident's name or SSN.
   */
  residentReference?: string;

  /**
   * Case reference associated with the resource.
   */
  caseRef?: string;
}

export interface ResourceAccessFacts {
  /**
   * True only when the authenticated resident owns this resource.
   * Ownership must be established by a trusted server-side lookup.
   */
  isResidentOwner: boolean;

  /**
   * True only when the caseworker is assigned to this case/resource.
   */
  isAssignedCaseworker: boolean;

  /**
   * True only when the operator has an approved operational grant
   * for this resource and requested operation.
   */
  hasOperatorGrant: boolean;

  /**
   * True only when an administrator has an explicit grant for
   * this resource and requested operation.
   */
  hasAdministratorGrant: boolean;

  /**
   * True only when the system identity is authorized for this
   * particular operation by trusted server-side policy.
   */
  hasSystemGrant: boolean;
}

export interface ResourceAccessResolver {
  resolve(input: {
    principal: AuthenticatedPrincipal;
    permission: AuthorizationPermission;
    resource: AuthorizationResource;
  }): Promise<ResourceAccessFacts>;
}

export interface AuthorizationRequest {
  principal?: AuthenticatedPrincipal | null;
  permission: AuthorizationPermission;
  resource: AuthorizationResource;
}

export interface AuthorizationSuccess {
  authorized: true;
  principal: AuthenticatedPrincipal;
  permission: AuthorizationPermission;
}

export interface AuthorizationFailure {
  authorized: false;
  statusCode: 401 | 403;
  code: "AUTHENTICATION_REQUIRED" | "PERMISSION_DENIED";
  message: string;
}

export type AuthorizationResult =
  | AuthorizationSuccess
  | AuthorizationFailure;

export interface AuthorizationConfig {
  /**
   * Optional additional permissions granted to selected roles.
   * These permissions still require resource-level authorization.
   */
  additionalRolePermissions?: Partial<
    Record<AuthorizationRole, AuthorizationPermission[]>
  >;

  /**
   * SYSTEM permissions are separately allowlisted.
   * A SYSTEM role never receives access through a wildcard.
   */
  systemPermissions?: AuthorizationPermission[];
}

const DEFAULT_ROLE_PERMISSIONS: Record<
  AuthorizationRole,
  AuthorizationPermission[]
> = {
  RESIDENT: [
    "application:read",
    "application:create",
    "application:update",
    "application:submit",
    "action:read",
    "action:complete",
    "action:dismiss",
    "case:read",
    "agency-notice:read",
    "obligation:read"
  ],

  CASEWORKER: [
    "application:read",
    "application:update",
    "action:read",
    "action:create",
    "action:update",
    "action:complete",
    "case:read",
    "case:update",
    "agency-notice:read",
    "agency-notice:create",
    "obligation:read",
    "obligation:update"
  ],

  OPERATOR: [
    "application:read",
    "application:update",
    "action:read",
    "action:create",
    "action:update",
    "action:approve",
    "audit:read",
    "case:read",
    "case:update",
    "agency-notice:read",
    "agency-notice:create",
    "obligation:read",
    "obligation:update",
    "system:process-event"
  ],

  ADMINISTRATOR: [
    "audit:read",
    "system:manage"
  ],

  SYSTEM: []
};

export class AuthorizationMiddleware {
  private readonly rolePermissions: Record<
    AuthorizationRole,
    Set<AuthorizationPermission>
  >;

  private readonly systemPermissions: Set<AuthorizationPermission>;

  constructor(
    private readonly resolver: ResourceAccessResolver,
    config: AuthorizationConfig = {}
  ) {
    this.rolePermissions = {
      RESIDENT: new Set(DEFAULT_ROLE_PERMISSIONS.RESIDENT),
      CASEWORKER: new Set(DEFAULT_ROLE_PERMISSIONS.CASEWORKER),
      OPERATOR: new Set(DEFAULT_ROLE_PERMISSIONS.OPERATOR),
      ADMINISTRATOR: new Set(DEFAULT_ROLE_PERMISSIONS.ADMINISTRATOR),
      SYSTEM: new Set()
    };

    for (const [role, permissions] of Object.entries(
      config.additionalRolePermissions ?? {}
    )) {
      const typedRole = role as AuthorizationRole;

      for (const permission of permissions ?? []) {
        this.rolePermissions[typedRole].add(permission);
      }
    }

    this.systemPermissions = new Set(
      config.systemPermissions ?? []
    );
  }

  /**
   * Authorizes one principal for one permission on one resource.
   *
   * Missing identity returns 401.
   * Insufficient role or resource access returns 403.
   * Resolver errors are allowed to propagate so infrastructure
   * failures cannot accidentally become successful authorization.
   */
  async authorize(
    request: AuthorizationRequest
  ): Promise<AuthorizationResult> {
    const { principal, permission, resource } = request;

    if (!principal) {
      return {
        authorized: false,
        statusCode: 401,
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required."
      };
    }

    if (
      !resource.resourceId.trim() ||
      !resource.resourceType.trim()
    ) {
      return this.denied();
    }

    const roles = principal.roles as AuthorizationRole[];

    const recognizedRoles = roles.filter((role) =>
      this.isRecognizedRole(role)
    );

    if (recognizedRoles.length === 0) {
      return this.denied();
    }

    const hasPermission = recognizedRoles.some((role) => {
      if (role === "SYSTEM") {
        return this.systemPermissions.has(permission);
      }

      return this.rolePermissions[role].has(permission);
    });

    if (!hasPermission) {
      return this.denied();
    }

    const access = await this.resolver.resolve({
      principal,
      permission,
      resource
    });

    const resourceAuthorized = recognizedRoles.some((role) => {
      switch (role) {
        case "RESIDENT":
          return access.isResidentOwner;

        case "CASEWORKER":
          return access.isAssignedCaseworker;

        case "OPERATOR":
          return access.hasOperatorGrant;

        case "ADMINISTRATOR":
          return access.hasAdministratorGrant;

        case "SYSTEM":
          return (
            this.systemPermissions.has(permission) &&
            access.hasSystemGrant
          );

        default:
          return false;
      }
    });

    if (!resourceAuthorized) {
      return this.denied();
    }

    return {
      authorized: true,
      principal,
      permission
    };
  }

  private isRecognizedRole(
    role: string
  ): role is AuthorizationRole {
    return (
      role === "RESIDENT" ||
      role === "CASEWORKER" ||
      role === "OPERATOR" ||
      role === "ADMINISTRATOR" ||
      role === "SYSTEM"
    );
  }

  private denied(): AuthorizationFailure {
    return {
      authorized: false,
      statusCode: 403,
      code: "PERMISSION_DENIED",
      message: "The requested operation is not authorized."
    };
  }
}
