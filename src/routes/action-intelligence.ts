import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest
} from "fastify";

import { z } from "zod";

import {
  ActionEngineService
} from "../intelligence/action-engine/service.js";

import type {
  ActionTransitionPrincipal
} from "../intelligence/action-engine/service.js";

import type {
  ResidentAuthMiddleware
} from "../middleware/auth.js";

const ActionQuerySchema = z.object({
  residentId: z.string().uuid(),
  program: z.enum([
    "SNAP",
    "MEDICAID",
    "TANF",
    "CCDF",
    "LIHEAP"
  ]).optional(),
  status: z.enum([
    "PENDING",
    "IN_PROGRESS",
    "COMPLETED",
    "DISMISSED"
  ]).optional()
});

const TransitionBodySchema = z.object({
  actionId: z.string().uuid(),
  residentId: z.string().uuid(),
  nextStatus: z.enum([
    "IN_PROGRESS",
    "COMPLETED",
    "DISMISSED"
  ]),
  idempotencyKey: z.string().min(8).max(128),
  reason: z.string().max(1000).optional()
});

type AuthenticatedFastifyRequest = FastifyRequest & {
  principal?: ActionTransitionPrincipal;
};

const DISCLAIMER =
  "Independent BEAST 3.0 development runtime; not an official FSSA service.";

export async function registerActionIntelligenceRoutes(
  app: FastifyInstance,
  engine: ActionEngineService,
  auth: ResidentAuthMiddleware
): Promise<void> {
  if (
    !auth ||
    typeof auth.requireJOSEAuth !== "function" ||
    typeof auth.requireResidentOwnership !== "function"
  ) {
    throw new Error(
      "Resident authentication middleware is required."
    );
  }

  app.get(
    "/api/v1/residents/:residentId/actions",
    {
      preHandler: [
        auth.requireJOSEAuth,
        auth.requireResidentOwnership("residentId")
      ]
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply
    ) => {
      const parsed = ActionQuerySchema.safeParse({
        ...(request.query as Record<string, unknown>),
        residentId: (
          request.params as { residentId?: string }
        ).residentId
      });

      if (!parsed.success) {
        return reply.code(400).send({
          error: "INVALID_QUERY",
          disclaimer: DISCLAIMER
        });
      }

      const actions = await engine.listPrioritizedActions(
        parsed.data
      );

      return reply.code(200).send({
        data: actions
      });
    }
  );

  app.post(
    "/api/v1/actions/transitions",
    {
      preHandler: [
        auth.requireJOSEAuth,
        auth.requireResidentOwnership("residentId")
      ]
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply
    ) => {
      const parsed = TransitionBodySchema.safeParse(
        request.body
      );

      if (!parsed.success) {
        return reply.code(400).send({
          error: "INVALID_TRANSITION_PAYLOAD",
          disclaimer: DISCLAIMER
        });
      }

      const principal = (
        request as AuthenticatedFastifyRequest
      ).principal;

      if (!principal) {
        return reply.code(401).send({
          error: "AUTHENTICATED_PRINCIPAL_REQUIRED",
          disclaimer: DISCLAIMER
        });
      }

      const transition = await engine.recordTransition({
        ...parsed.data,
        principal
      });

      return reply.code(200).send({
        data: transition
      });
    }
  );
}
