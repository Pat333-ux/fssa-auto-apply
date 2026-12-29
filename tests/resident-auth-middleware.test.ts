import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

import {
  createResidentAuthMiddleware,
  requireJOSEAuth as legacyRequireJOSEAuth,
  requireResidentOwnership as legacyRequireResidentOwnership,
  type ResidentAuthMiddleware,
  type ResidentIdentityResolver,
  type ResidentJwtConfig,
} from "../src/middleware/auth.js";

const SECRET =
  "test-only-secret-that-is-long-enough-for-hs256";

const CONFIG: Required<ResidentJwtConfig> = {
  JWT_SIGNING_SECRET: SECRET,
  JWT_ISSUER: "https://identity.example.gov",
  JWT_AUDIENCE: "beast-resident-api",
};

const ACTIVE_IDENTITY = {
  resolved: true as const,
  identityId: "identity-001",
  residentId: "resident-001",
};

const openApps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});

function createResolver(
  resolve: ResidentIdentityResolver["resolve"] = async () =>
    ACTIVE_IDENTITY
): ResidentIdentityResolver {
  return { resolve };
}

async function createToken(
  roles: string[] | null = ["RESIDENT"],
  overrides: {
    issuer?: string;
    audience?: string;
    subject?: string;
    expiration?: string;
  } = {}
): Promise<string> {
  const payload = roles === null ? {} : { roles };

  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(overrides.issuer ?? CONFIG.JWT_ISSUER)
    .setAudience(overrides.audience ?? CONFIG.JWT_AUDIENCE)
    .setSubject(overrides.subject ?? "external-subject-001")
    .setExpirationTime(overrides.expiration ?? "5m")
    .sign(new TextEncoder().encode(SECRET));
}

async function createApp(
  auth?: ResidentAuthMiddleware
): Promise<FastifyInstance> {
  const app = Fastify();
  openApps.push(app);

  const middleware =
    auth ??
    createResidentAuthMiddleware(CONFIG, createResolver());

  app.get(
    "/residents/:residentId",
    {
      preHandler: [
        middleware.requireJOSEAuth,
        middleware.requireResidentOwnership("residentId"),
      ],
    },
    async (request) => ({
      principal: request.principal,
    })
  );

  app.post(
    "/resident-action",
    {
      preHandler: [
        middleware.requireJOSEAuth,
        middleware.requireResidentOwnership("residentId"),
      ],
    },
    async (request) => ({
      principal: request.principal,
    })
  );

  return app;
}

describe("createResidentAuthMiddleware configuration", () => {
  it("rejects a missing signing secret", () => {
    expect(
      () =>
        createResidentAuthMiddleware(
          { ...CONFIG, JWT_SIGNING_SECRET: undefined },
          createResolver()
        )
    ).toThrow("A JWT signing secret of at least 32 characters is required");
  });

  it("rejects a signing secret shorter than 32 characters", () => {
    expect(
      () =>
        createResidentAuthMiddleware(
          { ...CONFIG, JWT_SIGNING_SECRET: "too-short" },
          createResolver()
        )
    ).toThrow("A JWT signing secret of at least 32 characters is required");
  });

  it("rejects a missing trusted issuer", () => {
    expect(
      () =>
        createResidentAuthMiddleware(
          { ...CONFIG, JWT_ISSUER: undefined },
          createResolver()
        )
    ).toThrow("A trusted JWT issuer is required");
  });

  it("rejects a missing trusted audience", () => {
    expect(
      () =>
        createResidentAuthMiddleware(
          { ...CONFIG, JWT_AUDIENCE: undefined },
          createResolver()
        )
    ).toThrow("A trusted JWT audience is required");
  });

  it("rejects a missing identity resolver", () => {
    expect(
      () =>
        createResidentAuthMiddleware(
          CONFIG,
          undefined as unknown as ResidentIdentityResolver
        )
    ).toThrow("A valid resident identity resolver is required");
  });
});

describe("resident JWT authentication", () => {
  it("rejects a request without a bearer token", async () => {
    const app = await createApp();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: "MISSING_BEARER_TOKEN",
    });
  });

  it("rejects an empty bearer token", async () => {
    const app = await createApp();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: "Bearer " },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: "MISSING_BEARER_TOKEN",
    });
  });

  it("rejects an invalid token", async () => {
    const app = await createApp();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: "Bearer invalid.token.value" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: "INVALID_BEARER_TOKEN",
    });
  });

  it("rejects a token signed by an untrusted issuer", async () => {
    const app = await createApp();
    const token = await createToken(["RESIDENT"], {
      issuer: "https://untrusted.example.com",
    });

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error).toBe("INVALID_BEARER_TOKEN");
  });

  it("rejects a token with the wrong audience", async () => {
    const app = await createApp();
    const token = await createToken(["RESIDENT"], {
      audience: "another-api",
    });

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error).toBe("INVALID_BEARER_TOKEN");
  });

  it("rejects an expired token", async () => {
    const app = await createApp();
    const token = await createToken(["RESIDENT"], {
      expiration: "0s",
    });

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error).toBe("INVALID_BEARER_TOKEN");
  });

  it("rejects missing roles", async () => {
    const app = await createApp();
    const token = await createToken(null);

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "INVALID_OR_AMBIGUOUS_ROLE",
    });
  });

  it("rejects multiple roles", async () => {
    const app = await createApp();
    const token = await createToken(["RESIDENT", "ADMIN"]);

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("INVALID_OR_AMBIGUOUS_ROLE");
  });

  it("rejects an unsupported role", async () => {
    const app = await createApp();
    const token = await createToken(["UNKNOWN"]);

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("INVALID_OR_AMBIGUOUS_ROLE");
  });

  it.each(["ADMIN", "CASE_COORDINATOR"])(
    "rejects the %s role on resident-facing routes",
    async (role) => {
      const app = await createApp();
      const token = await createToken([role]);

      const response = await app.inject({
        method: "GET",
        url: "/residents/resident-001",
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: "RESIDENT_ROLE_REQUIRED",
      });
    }
  );

  it("resolves an active resident and creates a database-derived principal", async () => {
    const resolver = vi.fn(async () => ACTIVE_IDENTITY);
    const auth = createResidentAuthMiddleware(
      CONFIG,
      createResolver(resolver)
    );
    const app = await createApp(auth);
    const token = await createToken();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      principal: {
        sub: "external-subject-001",
        role: "RESIDENT",
        identityId: "identity-001",
        residentIds: ["resident-001"],
      },
    });

    expect(resolver).toHaveBeenCalledWith(
      CONFIG.JWT_ISSUER,
      "external-subject-001"
    );
  });

  it("rejects a resident identity that cannot be resolved", async () => {
    const auth = createResidentAuthMiddleware(
      CONFIG,
      createResolver(async () => ({
        resolved: false,
        reason: "IDENTITY_NOT_FOUND",
      }))
    );
    const app = await createApp(auth);
    const token = await createToken();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "RESIDENT_IDENTITY_NOT_ACTIVE",
    });
  });

  it("returns 503 when identity resolution fails", async () => {
    const auth = createResidentAuthMiddleware(
      CONFIG,
      createResolver(async () => {
        throw new Error("Database unavailable");
      })
    );
    const app = await createApp(auth);
    const token = await createToken();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "IDENTITY_RESOLUTION_UNAVAILABLE",
    });
  });
});

describe("resident ownership authorization", () => {
  it("allows access to the authenticated resident's own record", async () => {
    const app = await createApp();
    const token = await createToken();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-001",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
  });

  it("denies access to another resident's record", async () => {
    const app = await createApp();
    const token = await createToken();

    const response = await app.inject({
      method: "GET",
      url: "/residents/resident-999",
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "RESIDENT_OWNERSHIP_DENIED",
    });
  });

  it("checks resident ownership in a request body", async () => {
    const app = await createApp();
    const token = await createToken();

    const response = await app.inject({
      method: "POST",
      url: "/resident-action",
      headers: { authorization: `Bearer ${token}` },
      payload: { residentId: "resident-001" },
    });

    expect(response.statusCode).toBe(200);
  });

  it("denies a body targeting another resident", async () => {
    const app = await createApp();
    const token = await createToken();

    const response = await app.inject({
      method: "POST",
      url: "/resident-action",
      headers: { authorization: `Bearer ${token}` },
      payload: { residentId: "resident-999" },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "RESIDENT_OWNERSHIP_DENIED",
    });
  });

  it("denies requests without a resident target", async () => {
    const app = await createApp();
    const token = await createToken();

    const response = await app.inject({
      method: "POST",
      url: "/resident-action",
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toBe("RESIDENT_OWNERSHIP_DENIED");
  });
});

describe("legacy authentication exports", () => {
  it("fails closed when the legacy authentication handler is used", async () => {
    const app = Fastify();
    openApps.push(app);

    app.get(
      "/legacy",
      { preHandler: [legacyRequireJOSEAuth] },
      async () => ({ ok: true })
    );

    const response = await app.inject({
      method: "GET",
      url: "/legacy",
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "AUTHENTICATION_NOT_CONFIGURED",
    });
  });

  it("fails closed when the legacy ownership handler is used", async () => {
    const app = Fastify();
    openApps.push(app);

    app.get(
      "/legacy/:residentId",
      {
        preHandler: [
          legacyRequireResidentOwnership("residentId"),
        ],
      },
      async () => ({ ok: true })
    );

    const response = await app.inject({
      method: "GET",
      url: "/legacy/resident-001",
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: "AUTHENTICATION_NOT_CONFIGURED",
    });
  });
});
