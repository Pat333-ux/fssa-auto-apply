/**
 * BEAST 3.0 — Action Route Registration
 *
 * File:
 * src/intelligence/action-engine/runtime/action-route-registration.ts
 *
 * Purpose:
 * Defines a framework-neutral registration contract for the Resident Action
 * Intelligence API. A framework-specific adapter can connect this contract
 * to Express, Fastify, or another HTTP server.
 *
 * Security:
 * The supplied handlers must include authentication, authorization,
 * validation, and appropriate error handling. This file does not implement
 * those controls itself.
 */

export type HttpMethod = "GET" | "POST" | "PATCH";

export type ActionRouteHandler = (
  request: unknown,
  response: unknown,
  next?: (error?: unknown) => void
) => unknown | Promise<unknown>;

export interface ActionRouteHandlers {
  create: ActionRouteHandler;
  getById: ActionRouteHandler;
  update: ActionRouteHandler;
  complete: ActionRouteHandler;
  dismiss: ActionRouteHandler;
  approve: ActionRouteHandler;
  getAudit: ActionRouteHandler;
  verifyAudit: ActionRouteHandler;
}

export interface ActionRouteDefinition {
  method: HttpMethod;
  path: string;
  handler: ActionRouteHandler;
  operation: keyof ActionRouteHandlers;
}

export interface ActionRouterPort {
  get(path: string, ...handlers: ActionRouteHandler[]): unknown;
  post(path: string, ...handlers: ActionRouteHandler[]): unknown;
  patch(path: string, ...handlers: ActionRouteHandler[]): unknown;
}

export interface ActionRouteRegistrationOptions {
  /**
   * Router instance or framework adapter implementing ActionRouterPort.
   */
  router: ActionRouterPort;

  /**
   * Handlers should already include the required authentication,
   * authorization, validation, and business logic.
   */
  handlers: ActionRouteHandlers;

  /**
   * Optional prefix for mounting the action API.
   * Defaults to /api/v1/intelligence-actions.
   */
  prefix?: string;
}

export interface ActionRouteRegistrationResult {
  prefix: string;
  registeredRoutes: ActionRouteDefinition[];
  routeCount: number;
}

const DEFAULT_PREFIX = "/api/v1/intelligence-actions";

const ROUTE_TEMPLATE: Array<{
  method: HttpMethod;
  path: string;
  operation: keyof ActionRouteHandlers;
}> = [
  {
    method: "POST",
    path: "",
    operation: "create",
  },
  {
    method: "GET",
    path: "/:id",
    operation: "getById",
  },
  {
    method: "PATCH",
    path: "/:id",
    operation: "update",
  },
  {
    method: "POST",
    path: "/:id/complete",
    operation: "complete",
  },
  {
    method: "POST",
    path: "/:id/dismiss",
    operation: "dismiss",
  },
  {
    method: "POST",
    path: "/:id/approve",
    operation: "approve",
  },
  {
    method: "GET",
    path: "/:id/audit",
    operation: "getAudit",
  },
  {
    method: "POST",
    path: "/:id/audit/verify",
    operation: "verifyAudit",
  },
];

export function registerActionRoutes(
  options: ActionRouteRegistrationOptions
): ActionRouteRegistrationResult {
  validateOptions(options);

  const prefix = normalizePrefix(options.prefix ?? DEFAULT_PREFIX);

  const registeredRoutes: ActionRouteDefinition[] = ROUTE_TEMPLATE.map(
    (template) => ({
      method: template.method,
      path: `${prefix}${template.path}`,
      operation: template.operation,
      handler: options.handlers[template.operation],
    })
  );

  for (const route of registeredRoutes) {
    registerRoute(options.router, route);
  }

  return {
    prefix,
    registeredRoutes,
    routeCount: registeredRoutes.length,
  };
}

function registerRoute(
  router: ActionRouterPort,
  route: ActionRouteDefinition
): void {
  switch (route.method) {
    case "GET":
      router.get(route.path, route.handler);
      return;

    case "POST":
      router.post(route.path, route.handler);
      return;

    case "PATCH":
      router.patch(route.path, route.handler);
      return;

    default: {
      const unsupportedMethod: never = route.method;
      throw new Error(
        `Unsupported action route method: ${unsupportedMethod}`
      );
    }
  }
}

function validateOptions(
  options: ActionRouteRegistrationOptions
): void {
  if (!options || typeof options !== "object") {
    throw new Error("Action route registration options are required.");
  }

  if (!options.router) {
    throw new Error("An action router instance is required.");
  }

  for (const method of ["get", "post", "patch"] as const) {
    if (typeof options.router[method] !== "function") {
      throw new Error(
        `Action router must implement the ${method}() method.`
      );
    }
  }

  if (!options.handlers || typeof options.handlers !== "object") {
    throw new Error("Action route handlers are required.");
  }

  for (const operation of [
    "create",
    "getById",
    "update",
    "complete",
    "dismiss",
    "approve",
    "getAudit",
    "verifyAudit",
  ] as const) {
    if (typeof options.handlers[operation] !== "function") {
      throw new Error(
        `Missing or invalid action route handler: ${operation}`
      );
    }
  }
}

function normalizePrefix(prefix: string): string {
  if (typeof prefix !== "string" || prefix.trim().length === 0) {
    throw new Error("Action route prefix must be a non-empty string.");
  }

  const normalized = `/${prefix.trim()}`
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");

  if (normalized.includes("..")) {
    throw new Error("Action route prefix cannot contain path traversal.");
  }

  return normalized;
}
