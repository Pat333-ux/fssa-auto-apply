import type {
  FastifyReply,
  FastifyRequest,
  preHandlerHookHandler
} from "fastify";
import { jwtVerify, type JWTPayload } from "jose";

export type ResidentRole =
  | "RESIDENT"
  | "CASE_COORDINATOR"
  | "ADMIN";

export interface VerifiedPrincipal {
  sub: string;
  role: ResidentRole;
  residentIds: string[];
  identityId: string;
}

export interface ResidentJwtConfig {
  JWT_SIGNING_SECRET?: string;
  JWT_ISSUER?: string;
  JWT_AUDIENCE?: string;
}

export interface ResidentIdentityResolver {
  resolve(
    issuer: string,
    subject: string
  ): Promise<
    | {
        resolved: true;
        identityId: string;
        residentId: string;
      }
    | {
        resolved: false;
        reason: string;
      }
  >;
}

export interface ResidentAuthMiddleware {
  requireJOSEAuth: preHandlerHookHandler;
  requireResidentOwnership: (
    fieldName: "residentId"
  ) => preHandlerHookHandler;
}

declare module "fastify" {
  interface FastifyRequest {
    principal?: VerifiedPrincipal;
  }
}

function isResidentRole(value: unknown): value is ResidentRole {
  return (
    value === "RESIDENT" ||
    value === "CASE_COORDINATOR" ||
    value === "ADMIN"
  );
}

function extractSingleRole(
  payload: JWTPayload
): ResidentRole | null {
  const roles = payload["roles"];

  if (
    !Array.isArray(roles) ||
    roles.length !== 1 ||
    !isResidentRole(roles[0])
  ) {
    return null;
  }

  return roles[0];
}

export function createResidentAuthMiddleware(
  config: ResidentJwtConfig,
  identityService: ResidentIdentityResolver
): ResidentAuthMiddleware {
  if (
    typeof config.JWT_SIGNING_SECRET !== "string" ||
    config.JWT_SIGNING_SECRET.length < 32
  ) {
    throw new Error(
      "A JWT signing secret of at least 32 characters is required"
    );
  }

  if (
    typeof config.JWT_ISSUER !== "string" ||
    !config.JWT_ISSUER.trim()
  ) {
    throw new Error("A trusted JWT issuer is required");
  }

  if (
    typeof config.JWT_AUDIENCE !== "string" ||
    !config.JWT_AUDIENCE.trim()
  ) {
    throw new Error("A trusted JWT audience is required");
  }

  if (
    !identityService ||
    typeof identityService.resolve !== "function"
  ) {
    throw new Error(
      "A valid resident identity resolver is required"
    );
  }

  const secret = new TextEncoder().encode(
    config.JWT_SIGNING_SECRET
  );

  const issuer = config.JWT_ISSUER;
  const audience = config.JWT_AUDIENCE;

  const requireJOSEAuth: preHandlerHookHandler = async (
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> => {
    const authHeader = request.headers.authorization;

    if (
      typeof authHeader !== "string" ||
      !authHeader.startsWith("Bearer ")
    ) {
      return reply.code(401).send({
        error: "MISSING_BEARER_TOKEN"
      });
    }

    const token = authHeader.slice("Bearer ".length).trim();

    if (!token) {
      return reply.code(401).send({
        error: "MISSING_BEARER_TOKEN"
      });
    }

    let payload: JWTPayload;

    try {
      const verified = await jwtVerify(token, secret, {
        algorithms: ["HS256"],
        issuer,
        audience,
        requiredClaims: ["iss", "aud", "sub", "exp"]
      });

      payload = verified.payload;
    } catch {
      return reply.code(401).send({
        error: "INVALID_BEARER_TOKEN"
      });
    }

    if (
      typeof payload.iss !== "string" ||
      typeof payload.sub !== "string" ||
      !payload.sub.trim()
    ) {
      return reply.code(401).send({
        error: "INVALID_TOKEN_IDENTITY"
      });
    }

    const role = extractSingleRole(payload);

    if (!role) {
      return reply.code(403).send({
        error: "INVALID_OR_AMBIGUOUS_ROLE"
      });
    }

    // These endpoints are resident-facing.
    // Administrative and coordinator access requires separate,
    // explicitly scoped authorization.
    if (role !== "RESIDENT") {
      return reply.code(403).send({
        error: "RESIDENT_ROLE_REQUIRED"
      });
    }

    let identity;

    try {
      identity = await identityService.resolve(
        payload.iss,
        payload.sub
      );
    } catch {
      return reply.code(503).send({
        error: "IDENTITY_RESOLUTION_UNAVAILABLE"
      });
    }

    if (
      !identity.resolved ||
      !identity.identityId?.trim() ||
      !identity.residentId?.trim()
    ) {
      return reply.code(403).send({
        error: "RESIDENT_IDENTITY_NOT_ACTIVE"
      });
    }

    request.principal = {
      sub: payload.sub,
      role: "RESIDENT",
      identityId: identity.identityId,
      residentIds: [identity.residentId]
    };
  };

  const requireResidentOwnership = (
    fieldName: "residentId"
  ): preHandlerHookHandler => {
    return async (
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<void> => {
      const principal = request.principal;

      if (!principal) {
        return reply.code(401).send({
          error: "UNAUTHENTICATED"
        });
      }

      if (principal.role !== "RESIDENT") {
        return reply.code(403).send({
          error: "RESIDENT_ROLE_REQUIRED"
        });
      }

      const params = (request.params ?? {}) as Record<
        string,
        unknown
      >;

      const body = (request.body ?? {}) as Record<
        string,
        unknown
      >;

      const targetResidentId =
        typeof params[fieldName] === "string"
          ? params[fieldName]
          : typeof body[fieldName] === "string"
            ? body[fieldName]
            : undefined;

      if (
        !targetResidentId ||
        !principal.residentIds.includes(targetResidentId)
      ) {
        return reply.code(403).send({
          error: "RESIDENT_OWNERSHIP_DENIED"
        });
      }
    };
  };

  return {
    requireJOSEAuth,
    requireResidentOwnership
  };
}

// Legacy route imports fail closed until routes receive an
// explicitly configured authentication middleware instance.
export const requireJOSEAuth: preHandlerHookHandler = async (
  _request,
  reply
) => {
  return reply.code(503).send({
    error: "AUTHENTICATION_NOT_CONFIGURED"
  });
};

export function requireResidentOwnership(
  _fieldName: "residentId"
): preHandlerHookHandler {
  return async (_request, reply) => {
    return reply.code(503).send({
      error: "AUTHENTICATION_NOT_CONFIGURED"
    });
  };
}
