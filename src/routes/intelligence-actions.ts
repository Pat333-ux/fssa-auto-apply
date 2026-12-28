
import type {
  AuthenticatedPrincipal
} from "../middleware/authentication.js";

import {
  AuthorizationMiddleware,
  type AuthorizationAction,
  type AuthorizationResource
} from "../middleware/authorization.js";

export interface ActionHttpRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  params?: Record<string, string>;
  body?: unknown;
  requestId?: string;
}

export interface ActionHttpResponse {
  statusCode: number;
  body: Record<string, unknown>;
}

export interface AuthenticatedRequestContext {
  principal: AuthenticatedPrincipal;
}

export interface ActionRecord {
  actionId: string;
  residentReference: string;
  caseReference?: string;
  status: string;
  [key: string]: unknown;
}

export interface ActionService {
  getById(actionId: string): Promise<ActionRecord | null>;

  create(
    input: Record<string, unknown>,
    principal: AuthenticatedPrincipal
  ): Promise<ActionRecord>;

  update(
    actionId: string,
    input: Record<string, unknown>,
    principal: AuthenticatedPrincipal
  ): Promise<ActionRecord>;

  complete(
    actionId: string,
    principal: AuthenticatedPrincipal
  ): Promise<ActionRecord>;

  dismiss(
    actionId: string,
    reason: string,
    principal: AuthenticatedPrincipal
  ): Promise<ActionRecord>;

  approve(
    actionId: string,
    reason: string,
    principal: AuthenticatedPrincipal
  ): Promise<ActionRecord>;
}

export interface ActionAuditReader {
  getActionHistory(actionId: string): Promise<unknown[]>;
  verifyIntegrity(actionId: string): Promise<{
    valid: boolean;
    checkedRecords: number;
    message?: string;
  }>;
}

export interface ActionRouteDependencies {
  authenticate(
    request: ActionHttpRequest
  ): Promise<AuthenticatedRequestContext | null>;

  authorization: AuthorizationMiddleware;
  actions: ActionService;
  audit: ActionAuditReader;
}

interface RouteOperation {
  action: AuthorizationAction;
  resourceType: AuthorizationResource["type"];
}

export class IntelligenceActionRoutes {
  constructor(
    private readonly dependencies: ActionRouteDependencies
  ) {}

  async handle(
    request: ActionHttpRequest
  ): Promise<ActionHttpResponse> {
    try {
      const context =
        await this.dependencies.authenticate(request);

      if (!context?.principal) {
        return this.respond(401, {
          error: "AUTHENTICATION_REQUIRED",
          message: "A valid authenticated identity is required."
        });
      }

      const method = request.method.toUpperCase();
      const path = this.normalizePath(request.path);
      const segments = path.split("/").filter(Boolean);

      if (
        segments[0] !== "api" ||
        segments[1] !== "v1" ||
        segments[2] !== "intelligence-actions"
      ) {
        return this.respond(404, {
          error: "ROUTE_NOT_FOUND"
        });
      }

      const actionId = segments[3];

      if (segments.length === 3 && method === "POST") {
        return this.createAction(request, context);
      }

      if (!actionId) {
        return this.respond(405, {
          error: "METHOD_NOT_ALLOWED"
        });
      }

      if (
        segments.length === 4 &&
        method === "GET"
      ) {
        return this.readAction(actionId, request, context);
      }

      if (
        segments.length === 4 &&
        method === "PATCH"
      ) {
        return this.updateAction(actionId, request, context);
      }

      if (
        segments.length === 5 &&
        segments[4] === "complete" &&
        method === "POST"
      ) {
        return this.completeAction(actionId, request, context);
      }

      if (
        segments.length === 5 &&
        segments[4] === "dismiss" &&
        method === "POST"
      ) {
        return this.dismissAction(actionId, request, context);
      }

      if (
        segments.length === 5 &&
        segments[4] === "approve" &&
        method === "POST"
      ) {
        return this.approveAction(actionId, request, context);
      }

      if (
        segments.length === 5 &&
        segments[4] === "audit" &&
        method === "GET"
      ) {
        return this.readAudit(actionId, request, context);
      }

      if (
        segments.length === 6 &&
        segments[4] === "audit" &&
        segments[5] === "verify" &&
        method === "POST"
      ) {
        return this.verifyAudit(actionId, request, context);
      }

      return this.respond(404, {
        error: "ROUTE_NOT_FOUND"
      });
    } catch {
      return this.respond(500, {
        error: "INTERNAL_SERVER_ERROR",
        message: "The action request could not be completed."
      });
    }
  }

  private async createAction(
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const input = this.getObjectBody(request.body);

    if (!input) {
      return this.respond(400, {
        error: "INVALID_REQUEST_BODY"
      });
    }

    const residentReference =
      this.getString(input.residentReference);

    if (!residentReference) {
      return this.respond(400, {
        error: "RESIDENT_REFERENCE_REQUIRED"
      });
    }

    const decision = await this.authorize(
      context.principal,
      "ACTION_CREATE",
      {
        type: "RESIDENT_ACTION",
        residentReference
      },
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    const record = await this.dependencies.actions.create(
      input,
      context.principal
    );

    return this.respond(201, {
      data: record
    });
  }

  private async readAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const record = await this.dependencies.actions.getById(
      actionId
    );

    if (!record) {
      return this.respond(404, {
        error: "ACTION_NOT_FOUND"
      });
    }

    const decision = await this.authorize(
      context.principal,
      "ACTION_READ",
      this.resourceFromRecord(record),
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    return this.respond(200, {
      data: record
    });
  }

  private async updateAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const record = await this.dependencies.actions.getById(
      actionId
    );

    if (!record) {
      return this.respond(404, {
        error: "ACTION_NOT_FOUND"
      });
    }

    const decision = await this.authorize(
      context.principal,
      "ACTION_UPDATE",
      this.resourceFromRecord(record),
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    const input = this.getObjectBody(request.body);

    if (!input) {
      return this.respond(400, {
        error: "INVALID_REQUEST_BODY"
      });
    }

    const updated = await this.dependencies.actions.update(
      actionId,
      input,
      context.principal
    );

    return this.respond(200, {
      data: updated
    });
  }

  private async completeAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    return this.executeAction(
      actionId,
      request,
      context,
      "ACTION_COMPLETE",
      principal =>
        this.dependencies.actions.complete(
          actionId,
          principal
        )
    );
  }

  private async dismissAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const input = this.getObjectBody(request.body);
    const reason = this.getString(input?.reason);

    if (!reason) {
      return this.respond(400, {
        error: "DISMISSAL_REASON_REQUIRED"
      });
    }

    return this.executeAction(
      actionId,
      request,
      context,
      "ACTION_DISMISS",
      principal =>
        this.dependencies.actions.dismiss(
          actionId,
          reason,
          principal
        )
    );
  }

  private async approveAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const input = this.getObjectBody(request.body);
    const reason = this.getString(input?.reason);

    if (!reason) {
      return this.respond(400, {
        error: "APPROVAL_REASON_REQUIRED"
      });
    }

    return this.executeAction(
      actionId,
      request,
      context,
      "ACTION_APPROVE",
      principal =>
        this.dependencies.actions.approve(
          actionId,
          reason,
          principal
        )
    );
  }

  private async readAudit(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const record = await this.dependencies.actions.getById(
      actionId
    );

    if (!record) {
      return this.respond(404, {
        error: "ACTION_NOT_FOUND"
      });
    }

    const decision = await this.authorize(
      context.principal,
      "AUDIT_READ",
      this.resourceFromRecord(record, "AUDIT_EVENT"),
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    const history =
      await this.dependencies.audit.getActionHistory(actionId);

    return this.respond(200, {
      data: history
    });
  }

  private async verifyAudit(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext
  ): Promise<ActionHttpResponse> {
    const record = await this.dependencies.actions.getById(
      actionId
    );

    if (!record) {
      return this.respond(404, {
        error: "ACTION_NOT_FOUND"
      });
    }

    const decision = await this.authorize(
      context.principal,
      "AUDIT_VERIFY",
      this.resourceFromRecord(record, "AUDIT_EVENT"),
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    const result =
      await this.dependencies.audit.verifyIntegrity(actionId);

    return this.respond(200, {
      data: result
    });
  }

  private async executeAction(
    actionId: string,
    request: ActionHttpRequest,
    context: AuthenticatedRequestContext,
    permission: AuthorizationAction,
    operation: (
      principal: AuthenticatedPrincipal
    ) => Promise<ActionRecord>
  ): Promise<ActionHttpResponse> {
    const record = await this.dependencies.actions.getById(
      actionId
    );

    if (!record) {
      return this.respond(404, {
        error: "ACTION_NOT_FOUND"
      });
    }

    const decision = await this.authorize(
      context.principal,
      permission,
      this.resourceFromRecord(record),
      request
    );

    if (!decision.allowed) {
      return this.authorizationResponse(decision);
    }

    const updated = await operation(context.principal);

    return this.respond(200, {
      data: updated
    });
  }

  private async authorize(
    principal: AuthenticatedPrincipal,
    action: AuthorizationAction,
    resource: AuthorizationResource,
    request: ActionHttpRequest
  ) {
    return this.dependencies.authorization.authorize({
      principal,
      action,
      resource,
      requestId: request.requestId
    });
  }

  private resourceFromRecord(
    record: ActionRecord,
    type: AuthorizationResource["type"] = "RESIDENT_ACTION"
  ): AuthorizationResource {
    return {
      type,
      id: record.actionId,
      residentReference: record.residentReference,
      caseReference: record.caseReference
    };
  }

  private authorizationResponse(
    decision: {
      statusCode: 200 | 401 | 403;
      code: string;
      reason: string;
    }
  ): ActionHttpResponse {
    if (decision.statusCode === 200) {
      return this.respond(500, {
        error: "INVALID_AUTHORIZATION_RESPONSE"
      });
    }

    return this.respond(decision.statusCode, {
      error: decision.code,
      message: decision.reason
    });
  }

  private getObjectBody(
    value: unknown
  ): Record<string, unknown> | null {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value as Record<string, unknown>;
  }

  private getString(value: unknown): string | null {
    if (typeof value !== "string") {
      return null;
    }

    const normalized = value.trim();

    return normalized.length > 0 ? normalized : null;
  }

  private normalizePath(path: string): string {
    const withoutQuery = path.split("?")[0];
    return withoutQuery.replace(/\/+$/, "");
  }

  private respond(
    statusCode: number,
    body: Record<string, unknown>
  ): ActionHttpResponse {
    return {
      statusCode,
      body
    };
  }
}
