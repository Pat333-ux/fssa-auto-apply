
import { describe, it, expect, beforeEach, vi } from "vitest";

import type {
  AuthenticatedPrincipal
} from "../../src/middleware/authentication";

import {
  AuthorizationMiddleware,
  type ResidentOwnershipResolver
} from "../../src/middleware/authorization";

import {
  IntelligenceActionRoutes,
  type ActionRecord,
  type ActionRouteDependencies,
  type ActionHttpRequest
} from "../../src/routes/intelligence-actions";

const residentPrincipal: AuthenticatedPrincipal = {
  subject: "resident-001",
  roles: ["RESIDENT"],
  issuer: "beast-test",
  audience: "beast-api",
  expiresAt: Date.now() + 60_000
};

const operatorPrincipal: AuthenticatedPrincipal = {
  subject: "operator-001",
  roles: ["OPERATOR"],
  issuer: "beast-test",
  audience: "beast-api",
  expiresAt: Date.now() + 60_000
};

const administratorPrincipal: AuthenticatedPrincipal = {
  subject: "admin-001",
  roles: ["ADMINISTRATOR"],
  issuer: "beast-test",
  audience: "beast-api",
  expiresAt: Date.now() + 60_000
};

const actionRecord: ActionRecord = {
  actionId: "action-001",
  residentReference: "resident-001",
  caseReference: "case-001",
  status: "RECOMMENDED",
  title: "Review benefits notice"
};

describe("Resident Action Intelligence security integration", () => {
  let routes: IntelligenceActionRoutes;
  let dependencies: ActionRouteDependencies;
  let currentPrincipal: AuthenticatedPrincipal | null;
  let records: Map<string, ActionRecord>;
  let ownershipResolver: ResidentOwnershipResolver;

  beforeEach(() => {
    currentPrincipal = residentPrincipal;

    records = new Map([
      [actionRecord.actionId, { ...actionRecord }]
    ]);

    ownershipResolver = {
      canAccessResident: vi.fn(
        async (principal, residentReference) =>
          principal.subject === residentReference
      )
    };

    dependencies = {
      authenticate: vi.fn(async () =>
        currentPrincipal
          ? { principal: currentPrincipal }
          : null
      ),

      authorization: new AuthorizationMiddleware({
        ownershipResolver
      }),

      actions: {
        getById: vi.fn(async id => records.get(id) ?? null),

        create: vi.fn(async input => {
          const record: ActionRecord = {
            actionId: "action-created",
            residentReference: String(input.residentReference),
            status: "DETECTED"
          };

          records.set(record.actionId, record);
          return record;
        }),

        update: vi.fn(async (id, input) => {
          const existing = records.get(id)!;
          const updated = { ...existing, ...input };
          records.set(id, updated as ActionRecord);
          return updated as ActionRecord;
        }),

        complete: vi.fn(async id => {
          const existing = records.get(id)!;
          const updated = { ...existing, status: "COMPLETED" };
          records.set(id, updated);
          return updated;
        }),

        dismiss: vi.fn(async (id, reason) => {
          const existing = records.get(id)!;
          const updated = {
            ...existing,
            status: "DISMISSED",
            dismissalReason: reason
          };
          records.set(id, updated);
          return updated;
        }),

        approve: vi.fn(async (id, reason) => {
          const existing = records.get(id)!;
          const updated = {
            ...existing,
            status: "APPROVED",
            approvalReason: reason
          };
          records.set(id, updated);
          return updated;
        })
      },

      audit: {
        getActionHistory: vi.fn(async () => [
          { eventId: "event-001", eventType: "ACTION_CREATED" }
        ]),

        verifyIntegrity: vi.fn(async () => ({
          valid: true,
          checkedRecords: 1
        }))
      }
    };

    routes = new IntelligenceActionRoutes(dependencies);
  });

  function request(
    method: string,
    path: string,
    body?: unknown
  ): ActionHttpRequest {
    return {
      method,
      path,
      headers: {},
      body,
      requestId: "test-request-001"
    };
  }

  it("rejects requests without an authenticated identity", async () => {
    currentPrincipal = null;

    const response = await routes.handle(
      request("GET", "/api/v1/intelligence-actions/action-001")
    );

    expect(response.statusCode).toBe(401);
    expect(response.body.error).toBe("AUTHENTICATION_REQUIRED");
  });

  it("allows a resident to read their own action", async () => {
    const response = await routes.handle(
      request("GET", "/api/v1/intelligence-actions/action-001")
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.data).toMatchObject({
      actionId: "action-001"
    });
  });

  it("denies a resident access to another resident's action", async () => {
    records.set("action-foreign", {
      actionId: "action-foreign",
      residentReference: "resident-999",
      status: "DETECTED"
    });

    const response = await routes.handle(
      request("GET", "/api/v1/intelligence-actions/action-foreign")
    );

    expect(response.statusCode).toBe(403);
    expect(response.body.error).toBe("RESOURCE_ACCESS_DENIED");
  });

  it("allows an operator to approve an action with a reason", async () => {
    currentPrincipal = operatorPrincipal;

    const response = await routes.handle(
      request(
        "POST",
        "/api/v1/intelligence-actions/action-001/approve",
        { reason: "Verified by authorized case review." }
      )
    );

    expect(response.statusCode).toBe(200);
    expect(dependencies.actions.approve).toHaveBeenCalled();
  });

  it("rejects approval without a reason", async () => {
    currentPrincipal = operatorPrincipal;

    const response = await routes.handle(
      request(
        "POST",
        "/api/v1/intelligence-actions/action-001/approve",
        {}
      )
    );

    expect(response.statusCode).toBe(400);
    expect(dependencies.actions.approve).not.toHaveBeenCalled();
  });

  it("does not allow a resident to approve an action", async () => {
    const response = await routes.handle(
      request(
        "POST",
        "/api/v1/intelligence-actions/action-001/approve",
        { reason: "Attempted resident approval." }
      )
    );

    expect(response.statusCode).toBe(403);
    expect(dependencies.actions.approve).not.toHaveBeenCalled();
  });

  it("restricts audit history to authorized operational roles", async () => {
    const response = await routes.handle(
      request(
        "GET",
        "/api/v1/intelligence-actions/action-001/audit"
      )
    );

    expect(response.statusCode).toBe(403);
    expect(dependencies.audit.getActionHistory).not.toHaveBeenCalled();
  });

  it("allows an operator to read audit history", async () => {
    currentPrincipal = operatorPrincipal;

    const response = await routes.handle(
      request(
        "GET",
        "/api/v1/intelligence-actions/action-001/audit"
      )
    );

    expect(response.statusCode).toBe(200);
    expect(dependencies.audit.getActionHistory).toHaveBeenCalledWith(
      "action-001"
    );
  });

  it("allows an administrator to verify audit integrity", async () => {
    currentPrincipal = administratorPrincipal;

    const response = await routes.handle(
      request(
        "POST",
        "/api/v1/intelligence-actions/action-001/audit/verify"
      )
    );

    expect(response.statusCode).toBe(200);
    expect(dependencies.audit.verifyIntegrity).toHaveBeenCalledWith(
      "action-001"
    );
  });

  it("rejects malformed create requests", async () => {
    const response = await routes.handle(
      request(
        "POST",
        "/api/v1/intelligence-actions",
        { title: "Missing resident reference" }
      )
    );

    expect(response.statusCode).toBe(400);
    expect(dependencies.actions.create).not.toHaveBeenCalled();
  });

  it("does not expose unknown routes", async () => {
    const response = await routes.handle(
      request("GET", "/api/v1/intelligence-actions/unknown/operation")
    );

    expect(response.statusCode).toBe(404);
    expect(response.body.error).toBe("ROUTE_NOT_FOUND");
  });

  it("does not grant administrators an override by default", async () => {
    const authorization = new AuthorizationMiddleware();

    const decision = await authorization.authorize({
      principal: administratorPrincipal,
      action: "ACTION_UPDATE",
      resource: {
        type: "RESIDENT_ACTION",
        residentReference: "resident-001"
      }
    });

    expect(decision.allowed).toBe(false);
    expect(decision.statusCode).toBe(403);
  });
});
