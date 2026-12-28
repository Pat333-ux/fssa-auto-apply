/**
 * BEAST 3.0 — Action Security Integration
 *
 * File:
 * src/intelligence/action-engine/runtime/action-security.integration.ts
 *
 * Purpose:
 * Provides a framework-neutral security boundary for Resident Action
 * Intelligence routes.
 *
 * Authentication, role authorization, and resident ownership resolution
 * are delegated to injected security providers. This module does not
 * implement token cryptography or replace the underlying security policies.
 */

export type ActionSecurityOperation =
  | "create"
  | "getById"
  | "update"
  | "complete"
  | "dismiss"
  | "approve"
  | "getAudit"
  | "verifyAudit";

export interface ActionSecurityPrincipal {
  subject: string;
  roles: string[];
  issuer?: string;
  audience?: string | string[];
  expiresAt?: number;
}

export interface ActionSecurityResource {
  actionId?: string;
  residentReference?: string;
  caseReference?: string;
}

export interface ActionSecurityRequest {
  params?: Record<string, string | undefined>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  principal?: ActionSecurityPrincipal;
  [key: string]: unknown;
}

export interface ActionSecurityResponse {
  status(code: number): ActionSecurityResponse;
  json(body: unknown): unknown;
}

export type ActionSecurityNext = (error?: unknown) => void;

export type ActionSecurityHandler = (
  request: ActionSecurityRequest,
  response: ActionSecurityResponse,
  next: ActionSecurityNext
) => unknown | Promise<unknown>;

export interface ActionAuthenticationPort {
  authenticate(
    request: ActionSecurityRequest
  ): Promise<ActionSecurityPrincipal>;
}

export interface ActionResourceResolverPort {
  resolve(
    operation: ActionSecurityOperation,
    request: ActionSecurityRequest
  ): Promise<ActionSecurityResource>;
}

export interface ActionAuthorizationPort {
  authorize(input: {
    principal: ActionSecurityPrincipal;
    operation: ActionSecurityOperation;
    resource: ActionSecurityResource;
  }): Promise<boolean>;
}

export interface ActionSecurityDependencies {
  authentication: ActionAuthenticationPort;
  resourceResolver: ActionResourceResolverPort;
  authorization: ActionAuthorizationPort;
}

export interface ActionSecurityIntegrationResult {
  handlers: Record<ActionSecurityOperation, ActionSecurityHandler>;
}

const OPERATIONS: ActionSecurityOperation[] = [
  "create",
  "getById",
  "update",
  "complete",
  "dismiss",
  "approve",
  "getAudit",
  "verifyAudit",
];

export function createActionSecurityIntegration(
  dependencies: ActionSecurityDependencies,
  handlers: Record<ActionSecurityOperation, ActionSecurityHandler>
): ActionSecurityIntegrationResult {
  validateDependencies(dependencies);
  validateHandlers(handlers);

  const securedHandlers = {} as Record<
    ActionSecurityOperation,
    ActionSecurityHandler
  >;

  for (const operation of OPERATIONS) {
    securedHandlers[operation] = createSecuredHandler(
      operation,
      dependencies,
      handlers[operation]
    );
  }

  return {
    handlers: securedHandlers,
  };
}

function createSecuredHandler(
  operation: ActionSecurityOperation,
  dependencies: ActionSecurityDependencies,
  downstreamHandler: ActionSecurityHandler
): ActionSecurityHandler {
  return async (request, response, next) => {
    try {
      const principal =
        await dependencies.authentication.authenticate(request);

      validatePrincipal(principal);

      // Attach the authenticated identity for downstream audit and
      // business logic. Never trust a principal supplied by the client.
      request.principal = principal;

      const resource =
        await dependencies.resourceResolver.resolve(operation, request);

      validateResource(operation, resource);

      const authorized = await dependencies.authorization.authorize({
        principal,
        operation,
        resource,
      });

      if (!authorized) {
        response.status(403).json({
          error: "FORBIDDEN",
          message: "You are not authorized to perform this action.",
        });
        return;
      }

      return await downstreamHandler(request, response, next);
    } catch (error) {
      if (isAuthenticationError(error)) {
        response.status(401).json({
          error: "UNAUTHENTICATED",
          message: "Authentication is required.",
        });
        return;
      }

      // Unexpected security-provider failures must not be converted into
      // authorization success. Forward them to centralized error handling.
      if (typeof next === "function") {
        return next(error);
      }

      throw error;
    }
  };
}

function validatePrincipal(
  principal: ActionSecurityPrincipal
): void {
  if (
    !principal ||
    typeof principal.subject !== "string" ||
    principal.subject.trim().length === 0 ||
    !Array.isArray(principal.roles) ||
    principal.roles.some(
      (role) => typeof role !== "string" || role.trim().length === 0
    )
  ) {
    throw new ActionSecurityIntegrationError(
      "Authentication provider returned an invalid principal."
    );
  }
}

function validateResource(
  operation: ActionSecurityOperation,
  resource: ActionSecurityResource
): void {
  if (!resource || typeof resource !== "object") {
    throw new ActionSecurityIntegrationError(
      "Resource resolver returned an invalid resource."
    );
  }

  // Read, update, approval, lifecycle, and audit operations must resolve
  // the target action before authorization can be evaluated.
  if (
    operation !== "create" &&
    (!resource.actionId || resource.actionId.trim().length === 0)
  ) {
    throw new ActionSecurityIntegrationError(
      "The target action could not be resolved."
    );
  }

  // A resident-scoped resource must have a resident reference. The
  // authorization provider is responsible for verifying ownership.
  if (
    resource.residentReference !== undefined &&
    resource.residentReference.trim().length === 0
  ) {
    throw new ActionSecurityIntegrationError(
      "Resource contains an invalid resident reference."
    );
  }
}

function validateDependencies(
  dependencies: ActionSecurityDependencies
): void {
  if (
    !dependencies ||
    typeof dependencies.authentication?.authenticate !== "function" ||
    typeof dependencies.resourceResolver?.resolve !== "function" ||
    typeof dependencies.authorization?.authorize !== "function"
  ) {
    throw new Error(
      "Action security integration requires authentication, resource resolution, and authorization providers."
    );
  }
}

function validateHandlers(
  handlers: Record<ActionSecurityOperation, ActionSecurityHandler>
): void {
  if (!handlers || typeof handlers !== "object") {
    throw new Error("Action security handlers are required.");
  }

  for (const operation of OPERATIONS) {
    if (typeof handlers[operation] !== "function") {
      throw new Error(
        `Missing action security handler: ${operation}`
      );
    }
  }
}

function isAuthenticationError(error: unknown): boolean {
  return (
    error instanceof ActionAuthenticationError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "UNAUTHENTICATED")
  );
}

export class ActionAuthenticationError extends Error {
  readonly code = "UNAUTHENTICATED";

  constructor(message = "Authentication failed.") {
    super(message);
    this.name = "ActionAuthenticationError";
  }
}

export class ActionSecurityIntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionSecurityIntegrationError";
  }
}

/**
 * Direct evaluation contract used by the Action Intelligence runtime.
 * This supplements the existing HTTP middleware factory above.
 */
export type ActionSecurityDecisionReason =
  | "AUTHORIZED"
  | "OWNERSHIP_DENIED"
  | "SECURITY_CHECK_FAILED"
  | "INVALID_PRINCIPAL";

export interface ActionSecurityDecision {
  allowed: boolean;
  reason: ActionSecurityDecisionReason;
}

export interface ActionSecurityEvaluationDependencies {
  authentication: {
    authenticate(
      request: ActionSecurityRequest
    ): Promise<ActionSecurityPrincipal>;
  };
  authorization: {
    authorize(input: {
      principal: ActionSecurityPrincipal;
      operation: string;
      resource: ActionSecurityResource;
    }): Promise<boolean>;
  };
  ownership: {
    ownsResidentReference(input: {
      principal: ActionSecurityPrincipal;
      residentReference: string;
    }): Promise<boolean>;
  };
  clock?: () => number;
}

export class ActionSecurityIntegration {
  private readonly dependencies: ActionSecurityEvaluationDependencies;
  private readonly clock: () => number;

  constructor(dependencies: ActionSecurityEvaluationDependencies) {
    if (
      !dependencies ||
      typeof dependencies.authentication?.authenticate !== "function" ||
      typeof dependencies.authorization?.authorize !== "function" ||
      typeof dependencies.ownership?.ownsResidentReference !== "function"
    ) {
      throw new Error(
        "Action security integration requires authentication, authorization, and ownership providers."
      );
    }

    this.dependencies = dependencies;
    this.clock = dependencies.clock ?? Date.now;
  }

  async evaluate(
    request: ActionSecurityRequest,
    operation: string,
    resource: ActionSecurityResource,
    _correlationId: string
  ): Promise<ActionSecurityDecision> {
    let principal: ActionSecurityPrincipal;

    try {
      principal =
        await this.dependencies.authentication.authenticate(request);
    } catch {
      return {
        allowed: false,
        reason: "SECURITY_CHECK_FAILED",
      };
    }

    try {
      validatePrincipal(principal);

      if (
        typeof principal.expiresAt !== "number" ||
        !Number.isFinite(principal.expiresAt) ||
        principal.expiresAt <= Math.floor(this.clock() / 1000)
      ) {
        return {
          allowed: false,
          reason: "INVALID_PRINCIPAL",
        };
      }

      if (!resource || typeof resource !== "object") {
        return {
          allowed: false,
          reason: "SECURITY_CHECK_FAILED",
        };
      }

      if (
        resource.residentReference !== undefined &&
        (
          typeof resource.residentReference !== "string" ||
          resource.residentReference.trim().length === 0
        )
      ) {
        return {
          allowed: false,
          reason: "SECURITY_CHECK_FAILED",
        };
      }

      if (
        principal.roles.includes("RESIDENT") &&
        resource.residentReference
      ) {
        const ownsResource =
          await this.dependencies.ownership.ownsResidentReference({
            principal,
            residentReference: resource.residentReference,
          });

        if (!ownsResource) {
          return {
            allowed: false,
            reason: "OWNERSHIP_DENIED",
          };
        }
      }

      const authorized =
        await this.dependencies.authorization.authorize({
          principal,
          operation,
          resource,
        });

      if (!authorized) {
        return {
          allowed: false,
          reason: "SECURITY_CHECK_FAILED",
        };
      }

      return {
        allowed: true,
        reason: "AUTHORIZED",
      };
    } catch {
      return {
        allowed: false,
        reason: "SECURITY_CHECK_FAILED",
      };
    }
  }
}
