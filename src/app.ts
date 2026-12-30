import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest
} from "fastify";
import rawBody from "fastify-raw-body";
import { Prisma, PrismaClient, type ProgramType } from "@prisma/client";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import { canonicalJson, sha256Prefixed, verifyHmacSignature } from "./crypto.js";
import { FssaApplicationSchema } from "./schemas/fssaApplication.schema.js";
import { ActionOrchestrator } from "./intelligence/action-engine/action-orchestrator.js";
import { ActionAuditRepository } from "./intelligence/action-engine/persistence/action-audit.repository.js";
import { ActionAuditService } from "./intelligence/action-engine/persistence/action-audit.service.js";
import { ActionEngineService } from "./intelligence/action-engine/service.js";
import { createResidentAuthMiddleware } from "./middleware/auth.js";
import { ResidentIdentityService } from "./services/resident-identity.js";
import { PrismaResidentIdentityRepository } from "./services/prisma-resident-identity-repository.js";
import { registerActionIntelligenceRoutes } from "./routes/action-intelligence.js";

declare module "fastify" {
  interface FastifyRequest {
    operator?: {
      actor: string;
      roles: string[];
    };
  }
}

const createApplicationSchema = z
  .object({
    program: z.enum(["SNAP", "MEDICAID", "TANF", "CCDF", "LIHEAP"]),
    county: z.string().min(2).max(64).default("VIGO"),
    applicantSeed: z.string().min(4),
    applicantPayload: z.record(z.string(), z.unknown()),
    targetDivisions: z.array(z.string().min(1)).default(["DIV_07_FAMILY_CURRICULUM"])
  })
  .strict();

const grantConsentSchema = z
  .object({
    scope: z.string().min(3).default("FSSA_FILING_AND_CROSS_DIVISION_SYNC"),
    signatureDigest: z.string().min(10),
    expiresAt: z.string().datetime().optional()
  })
  .strict();

const confirmSubmissionSchema = z
  .object({
    portalConfirmation: z.string().min(3),
    redeterminationDue: z.string().datetime().optional()
  })
  .strict();

const noticeSchema = z
  .object({
    noticeType: z.enum([
      "BENEFIT_APPROVED",
      "BENEFIT_DENIED",
      "VERIFICATION_REQUEST",
      "REDETERMINATION_DUE"
    ]),
    externalRef: z.string().min(3),
    summary: z.string().min(3),
    obligation: z
      .object({
        title: z.string().min(3),
        description: z.string().min(3),
        dueAt: z.string().datetime()
      })
      .strict()
      .optional()
  })
  .strict();

const webhookNoticeSchema = noticeSchema
  .extend({ caseRef: z.string().regex(/^sha256:[a-f0-9]{64}$/) })
  .strict();

export interface BuildAppOptions {
  prisma: PrismaClient;
  config: AppConfig;
}

const activeConsentWhere = (now: Date) => ({
  status: "GRANTED" as const,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }]
});

const eventTypeForNotice: Record<z.infer<typeof noticeSchema>["noticeType"], string> = {
  BENEFIT_APPROVED: "fssa.benefit.approved.v1",
  BENEFIT_DENIED: "fssa.benefit.denied.v1",
  VERIFICATION_REQUEST: "fssa.obligation.created.v1",
  REDETERMINATION_DUE: "fssa.redetermination.due.v1"
};

async function recordOutboxEvent(
  tx: Prisma.TransactionClient,
  event: {
    eventType: string;
    idempotencyKey: string;
    caseRef: string;
    program: ProgramType;
    targetDivisions: string[];
    consentActive: boolean;
    urgency?: string;
    payload: Prisma.InputJsonObject;
  }
) {
  await tx.eventOutbox.create({
    data: {
      ...event,
      payloadHash: sha256Prefixed(canonicalJson(event.payload))
    }
  });
}

function rawBodyString(request: FastifyRequest): string | undefined {
  if (typeof request.rawBody === "string") return request.rawBody;
  if (Buffer.isBuffer(request.rawBody)) return request.rawBody.toString("utf8");
  return undefined;
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? undefined : value;
}

export async function buildApp({ prisma, config }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: config.NODE_ENV !== "test" });

  await app.register(rawBody, {
    field: "rawBody",
    global: false,
    encoding: "utf8",
    runFirst: true
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "fssa-auto-apply",
    division: config.SOURCE_DIVISION,
    timestamp: new Date().toISOString()
  }));

  async function requireOperator(request: FastifyRequest, reply: FastifyReply) {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "Missing or invalid Bearer token" });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token || token !== config.OPERATOR_STATIC_TOKEN) {
      return reply.code(401).send({ error: "Unauthorized operator token" });
    }

    request.operator = {
      actor: "operator:static-dev",
      roles: ["fssa:admin"]
    };
  }

  app.post("/v1/fssa/apply", async (request, reply) => {
    const parsed = FssaApplicationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        status: "error",
        message: "Invalid FSSA application payload format",
        details: parsed.error.format()
      });
    }

    const record = await prisma.fssaApplication.create({
      data: {
        applicantUuid: parsed.data.applicantUuid,
        county: parsed.data.county,
        programType: parsed.data.programType,
        householdSize: parsed.data.householdSize,
        grossMonthlyIncome: parsed.data.grossMonthlyIncome,
        status: "SUBMITTED_TO_PIPELINE",
        submissionPayload: parsed.data.submissionPayload
      }
    });

    return reply.code(201).send({
      status: "success",
      message: "FSSA assistance application successfully structured and routed",
      applicationId: record.id,
      pipelineStatus: record.status
    });
  });

  app.post("/api/v1/applications", { preHandler: requireOperator }, async (request, reply) => {
    const parsed = createApplicationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid intake payload", issues: parsed.error.issues });
    }

    const { program, county, applicantSeed, applicantPayload, targetDivisions } = parsed.data;
    const normalizedCounty = county.toUpperCase();
    const caseRef = sha256Prefixed(`${program}:${normalizedCounty}:${applicantSeed}`);

    const appCase = await prisma.$transaction(async (tx) => {
      const existing = await tx.applicationCase.findUnique({ where: { caseRef } });
      if (existing) return existing;

      const created = await tx.applicationCase.create({
        data: {
          caseRef,
          program,
          county: normalizedCounty,
          status: "CONSENT_PENDING",
          applicantPayload: applicantPayload as Prisma.InputJsonObject,
          targetDivisions
        }
      });

      await tx.auditLog.create({
        data: {
          caseId: created.id,
          caseRef,
          action: "APPLICATION_CREATED",
          actor: request.operator?.actor ?? "system",
          details: { program, county: normalizedCounty }
        }
      });

      return created;
    });

    return reply.code(201).send({
      id: appCase.id,
      caseRef: appCase.caseRef,
      program: appCase.program,
      county: appCase.county,
      status: appCase.status
    });
  });

  app.post<{ Params: { id: string } }>(
    "/api/v1/applications/:id/consents",
    { preHandler: requireOperator },
    async (request, reply) => {
      const parsed = grantConsentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid consent payload", issues: parsed.error.issues });
      }

      const existing = await prisma.applicationCase.findUnique({ where: { id: request.params.id } });
      if (!existing) return reply.code(404).send({ error: "Application case not found" });

      const { scope, signatureDigest, expiresAt } = parsed.data;
      const consent = await prisma.$transaction(async (tx) => {
        const record = await tx.consentRecord.create({
          data: {
            caseId: existing.id,
            scope,
            signatureDigest,
            expiresAt: expiresAt ? new Date(expiresAt) : null
          }
        });

        if (existing.status === "CONSENT_PENDING" || existing.status === "INTAKE_DRAFT") {
          await tx.applicationCase.update({
            where: { id: existing.id },
            data: { status: "READY_FOR_SUBMISSION" }
          });
        }

        await recordOutboxEvent(tx, {
          eventType: "fssa.consent.granted.v1",
          idempotencyKey: `consent:${record.id}`,
          caseRef: existing.caseRef,
          program: existing.program,
          targetDivisions: existing.targetDivisions,
          consentActive: true,
          payload: { consentId: record.id, scope }
        });

        await tx.auditLog.create({
          data: {
            caseId: existing.id,
            caseRef: existing.caseRef,
            action: "CONSENT_GRANTED",
            actor: request.operator?.actor ?? "system",
            details: { consentId: record.id, scope }
          }
        });

        return record;
      });

      return reply.code(201).send(consent);
    }
  );

  app.post<{ Params: { id: string; consentId: string } }>(
    "/api/v1/applications/:id/consents/:consentId/revoke",
    { preHandler: requireOperator },
    async (request, reply) => {
      const existing = await prisma.applicationCase.findUnique({ where: { id: request.params.id } });
      if (!existing) return reply.code(404).send({ error: "Application case not found" });

      const revokeResult = await prisma.$transaction(async (tx) => {
        const consent = await tx.consentRecord.findFirst({
          where: { id: request.params.consentId, caseId: request.params.id }
        });
        if (!consent) return null;
        if (consent.status === "REVOKED") return { consent, changed: false };

        const revokedAt = new Date();
        const updateResult = await tx.consentRecord.updateMany({
          where: { id: consent.id, status: { not: "REVOKED" } },
          data: { status: "REVOKED", revokedAt }
        });
        const updated = await tx.consentRecord.findUniqueOrThrow({ where: { id: consent.id } });
        if (updateResult.count === 0) return { consent: updated, changed: false };

        await recordOutboxEvent(tx, {
          eventType: "fssa.consent.revoked.v1",
          idempotencyKey: `consent-revoke:${updated.id}`,
          caseRef: existing.caseRef,
          program: existing.program,
          targetDivisions: [],
          consentActive: false,
          payload: { consentId: updated.id, revokedAt: updated.revokedAt?.toISOString() ?? null }
        });

        await tx.auditLog.create({
          data: {
            caseId: existing.id,
            caseRef: existing.caseRef,
            action: "CONSENT_REVOKED",
            actor: request.operator?.actor ?? "system",
            details: { consentId: updated.id }
          }
        });

        return { consent: updated, changed: true };
      });

      if (!revokeResult) return reply.code(404).send({ error: "Consent record not found" });
      return reply.code(200).send(revokeResult.consent);
    }
  );

  app.post<{ Params: { id: string } }>(
    "/api/v1/applications/:id/confirm-submission",
    { preHandler: requireOperator },
    async (request, reply) => {
      const parsed = confirmSubmissionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "Invalid confirmation payload", issues: parsed.error.issues });
      }

      const submittedAt = new Date();
      const appCase = await prisma.$transaction(async (tx) => {
        const existing = await tx.applicationCase.findUnique({
          where: { id: request.params.id },
          include: { consents: { where: activeConsentWhere(submittedAt) } }
        });
        if (!existing) return { error: "not_found" as const };
        if (existing.status === "SUBMITTED") {
          if (existing.portalConfirmation === parsed.data.portalConfirmation) {
            return { case: existing, duplicate: true } as const;
          }
          return { error: "already_submitted" as const };
        }
        if (existing.status !== "READY_FOR_SUBMISSION") {
          return { error: "not_ready" as const };
        }
        if (existing.consents.length === 0) return { error: "consent_required" as const };

        const updated = await tx.applicationCase.update({
          where: { id: existing.id },
          data: {
            status: "SUBMITTED",
            portalConfirmation: parsed.data.portalConfirmation,
            submittedAt,
            redeterminationDue: parsed.data.redeterminationDue
              ? new Date(parsed.data.redeterminationDue)
              : null
          }
        });

        await recordOutboxEvent(tx, {
          eventType: "fssa.application.submitted.v1",
          idempotencyKey: `submission:${updated.id}`,
          caseRef: updated.caseRef,
          program: updated.program,
          targetDivisions: updated.targetDivisions,
          consentActive: true,
          payload: {
            submittedAt: submittedAt.toISOString(),
            confirmationHash: sha256Prefixed(parsed.data.portalConfirmation)
          }
        });

        await tx.auditLog.create({
          data: {
            caseId: updated.id,
            caseRef: updated.caseRef,
            action: "SUBMISSION_CONFIRMED",
            actor: request.operator?.actor ?? "system",
            details: { confirmationHash: sha256Prefixed(parsed.data.portalConfirmation) }
          }
        });

        return { case: updated, duplicate: false } as const;
      });

      if ("error" in appCase) {
        if (appCase.error === "not_found") {
          return reply.code(404).send({ error: "Application case not found" });
        }
        if (appCase.error === "already_submitted") {
          return reply.code(409).send({ error: "Application case was already submitted" });
        }
        if (appCase.error === "not_ready") {
          return reply.code(409).send({ error: "Application case is not ready for submission" });
        }
        return reply.code(409).send({ error: "Active consent required before confirming submission" });
      }

      return reply.code(200).send(appCase.case);
    }
  );

  async function ingestNotice(params: {
    caseId: string;
    noticeType: z.infer<typeof noticeSchema>["noticeType"];
    externalRef: string;
    summary: string;
    obligation?: z.infer<typeof noticeSchema>["obligation"];
    recordedBy: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const appCase = await tx.applicationCase.findUniqueOrThrow({
        where: { id: params.caseId },
        include: { consents: { where: activeConsentWhere(now) } }
      });
      const rawPayloadHash = sha256Prefixed(
        canonicalJson({
          caseRef: appCase.caseRef,
          noticeType: params.noticeType,
          externalRef: params.externalRef,
          summary: params.summary
        })
      );

      const notice = await tx.agencyNotice.create({
        data: {
          caseId: appCase.id,
          noticeType: params.noticeType,
          externalRef: params.externalRef,
          summary: params.summary,
          recordedBy: params.recordedBy,
          rawPayloadHash
        }
      });

      const obligation = params.obligation
        ? await tx.obligation.create({
            data: {
              caseId: appCase.id,
              title: params.obligation.title,
              description: params.obligation.description,
              dueAt: new Date(params.obligation.dueAt)
            }
          })
        : null;

      if (params.noticeType === "BENEFIT_APPROVED" || params.noticeType === "BENEFIT_DENIED") {
        await tx.applicationCase.update({
          where: { id: appCase.id },
          data: { status: params.noticeType === "BENEFIT_APPROVED" ? "APPROVED" : "DENIED" }
        });
      }

      const consentActive = appCase.consents.length > 0;
      await recordOutboxEvent(tx, {
        eventType: eventTypeForNotice[params.noticeType],
        idempotencyKey: `notice:${notice.id}`,
        caseRef: appCase.caseRef,
        program: appCase.program,
        targetDivisions: consentActive ? appCase.targetDivisions : [],
        consentActive,
        urgency: params.noticeType === "VERIFICATION_REQUEST" ? "HIGH" : "NORMAL",
        payload: {
          noticeId: notice.id,
          noticeType: params.noticeType,
          obligationId: obligation?.id ?? null
        }
      });

      await tx.auditLog.create({
        data: {
          caseId: appCase.id,
          caseRef: appCase.caseRef,
          action: "AGENCY_NOTICE_RECORDED",
          actor: params.recordedBy,
          details: { noticeId: notice.id, noticeType: params.noticeType }
        }
      });

      return { notice, obligation };
    });
  }

  app.post<{ Params: { caseId: string } }>(
    "/api/v1/cases/:caseId/notices",
    { preHandler: requireOperator },
    async (request, reply) => {
      const parsed = noticeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid notice payload", issues: parsed.error.issues });
      }
      const existing = await prisma.applicationCase.findUnique({
        where: { id: request.params.caseId },
        select: { id: true }
      });
      if (!existing) return reply.code(404).send({ error: "Case not found" });

      const result = await ingestNotice({
        caseId: existing.id,
        ...parsed.data,
        recordedBy: request.operator?.actor ?? "operator"
      });
      return reply.code(201).send(result);
    }
  );

  app.post(
    "/api/v1/webhooks/agency-notices",
    { config: { rawBody: true } },
    async (request, reply) => {
      const raw = rawBodyString(request);
      if (raw === undefined) {
        request.log.error("Raw webhook body was not captured");
        return reply.code(500).send({ error: "Webhook verification is unavailable" });
      }

      const valid = verifyHmacSignature({
        secret: config.AGENCY_WEBHOOK_HMAC_SECRET,
        timestampHeader: singleHeader(request.headers["x-beast-timestamp"]),
        signatureHeader: singleHeader(request.headers["x-beast-signature"]),
        rawBody: raw,
        maxSkewSeconds: config.WEBHOOK_MAX_SKEW_SECONDS
      });
      if (!valid) return reply.code(401).send({ error: "Invalid or expired HMAC signature" });

      const parsed = webhookNoticeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "Invalid webhook notice payload", issues: parsed.error.issues });
      }

      const appCase = await prisma.applicationCase.findUnique({
        where: { caseRef: parsed.data.caseRef },
        select: { id: true }
      });
      if (!appCase) return reply.code(404).send({ error: "Case not found for caseRef" });

      const result = await ingestNotice({
        caseId: appCase.id,
        ...parsed.data,
        recordedBy: "webhook:agency-notices"
      });
      return reply.code(201).send(result);
    }
  );

  app.post<{ Params: { caseId: string; obligationId: string } }>(
    "/api/v1/cases/:caseId/obligations/:obligationId/satisfy",
    { preHandler: requireOperator },
    async (request, reply) => {
      const obligation = await prisma.obligation.findFirst({
        where: { id: request.params.obligationId, caseId: request.params.caseId }
      });
      if (!obligation) return reply.code(404).send({ error: "Obligation not found" });

      const updated = await prisma.obligation.update({
        where: { id: obligation.id },
        data: { status: "SATISFIED", satisfiedAt: new Date() }
      });
      return reply.code(200).send(updated);
    }
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/applications/:id",
    { preHandler: requireOperator },
    async (request, reply) => {
      const appCase = await prisma.applicationCase.findUnique({
        where: { id: request.params.id },
        include: {
          consents: { orderBy: { grantedAt: "desc" } },
          notices: { orderBy: { receivedAt: "desc" } },
          obligations: { orderBy: { dueAt: "asc" } }
        }
      });
      if (!appCase) return reply.code(404).send({ error: "Application case not found" });
      return reply.code(200).send(appCase);
    }
  );

  app.get("/api/v1/obligations", { preHandler: requireOperator }, async (request, reply) => {
    const statusValue = (request.query as { status?: string }).status;
    const status = ["SATISFIED", "WAIVED", "OVERDUE"].includes(statusValue ?? "")
      ? (statusValue as "SATISFIED" | "WAIVED" | "OVERDUE")
      : "PENDING";

    const items = await prisma.obligation.findMany({
      where: { status },
      orderBy: { dueAt: "asc" },
      include: {
        applicationCase: {
          select: { id: true, caseRef: true, program: true, county: true, status: true }
        }
      }
    });
    return reply.code(200).send({ count: items.length, items });
  });


  const jwtSigningSecret = config.JWT_SIGNING_SECRET;
  const jwtIssuer = config.JWT_ISSUER;
  const jwtAudience = config.JWT_AUDIENCE;

  const hasAnyResidentJwtConfig = Boolean(
    jwtSigningSecret || jwtIssuer || jwtAudience
  );

  if (hasAnyResidentJwtConfig) {
    if (!jwtSigningSecret || !jwtIssuer || !jwtAudience) {
      throw new Error(
        "Resident JWT configuration is incomplete. Signing secret, issuer, and audience are all required."
      );
    }

    const identityRepository = new PrismaResidentIdentityRepository(prisma);
    const identityService = new ResidentIdentityService(identityRepository);

    const residentAuth = createResidentAuthMiddleware(
      {
        JWT_SIGNING_SECRET: jwtSigningSecret,
        JWT_ISSUER: jwtIssuer,
        JWT_AUDIENCE: jwtAudience
      },
      identityService
    );

    const actionOrchestrator = new ActionOrchestrator({
      audit: {
        hmacSecret: config.ACTION_AUDIT_HMAC_SECRET,
        maxRecordsPerAction: 100
      },
      rulesetVersion: config.ACTION_ENGINE_RULESET_VERSION
    });

    const actionAuditRepository = new ActionAuditRepository(prisma, {
      hmacSecret: config.ACTION_AUDIT_HMAC_SECRET,
      maxRecordsPerAction: 100
    });
    const actionAuditService = new ActionAuditService(actionAuditRepository);

    const actionEngine = new ActionEngineService(
      prisma,
      actionOrchestrator,
      {
        hmacSecret: config.ACTION_ENGINE_HMAC_SECRET,
        rulesetVersion: config.ACTION_ENGINE_RULESET_VERSION
      },
      actionAuditService
    );

    await registerActionIntelligenceRoutes(
      app,
      actionEngine,
      residentAuth
    );
  }

  return app;
}
