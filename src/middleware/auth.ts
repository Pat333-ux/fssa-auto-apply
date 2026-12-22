import type { FastifyReply, FastifyRequest } from "fastify";
import { jwtVerify, type JWTPayload } from "jose";

export interface VerifiedPrincipal {
  sub: string;
  role: "RESIDENT" | "CASE_COORDINATOR" | "ADMIN";
  residentIds: string[];
}

declare module "fastify" {
  interface FastifyRequest {
    principal?: VerifiedPrincipal;
  }
}

function extractRoles(payload: JWTPayload): VerifiedPrincipal["role"][] {
  const raw = payload["roles"];
  if (!Array.isArray(raw)) return ["RESIDENT"];
  return raw.filter(
    (r): r is VerifiedPrincipal["role"] =>
      r === "RESIDENT" || r === "CASE_COORDINATOR" || r === "ADMIN",
  );
}

export async function requireJOSEAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return reply.code(401).send({ error: "MISSING_BEARER_TOKEN" });
  }

  const token = authHeader.slice("Bearer ".length).trim();
  const secret = new TextEncoder().encode(process.env["JWT_SIGNING_SECRET"] ?? "");

  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });

    if (!payload.sub) {
      return reply.code(401).send({ error: "INVALID_TOKEN_SUBJECT" });
    }

    const roles = extractRoles(payload);
    const residentIds = Array.isArray(payload["resident_ids"])
      ? payload["resident_ids"].filter((id): id is string => typeof id === "string")
      : [payload.sub];

    request.principal = {
      sub: payload.sub,
      role: roles[0] ?? "RESIDENT",
      residentIds,
    };
  } catch {
    return reply.code(401).send({ error: "INVALID_BEARER_TOKEN" });
  }
}

export function requireResidentOwnership(fieldName: "residentId") {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const principal = request.principal;
    if (!principal) {
      return reply.code(401).send({ error: "UNAUTHENTICATED" });
    }

    if (principal.role === "ADMIN") {
      return;
    }

    const params = (request.params ?? {}) as Record<string, unknown>;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const targetResidentId =
      typeof params[fieldName] === "string"
        ? params[fieldName]
        : typeof body[fieldName] === "string"
          ? body[fieldName]
          : undefined;

    if (!targetResidentId || !principal.residentIds.includes(targetResidentId)) {
      return reply.code(403).send({ error: "RESIDENT_OWNERSHIP_DENIED" });
    }
  };
}
