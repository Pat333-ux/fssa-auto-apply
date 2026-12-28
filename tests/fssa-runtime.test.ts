import { Queue, QueueEvents, Worker } from "bullmq";
import { PrismaClient } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { computeHmacSignature } from "../src/crypto.js";
import { runDeadlineScanPass } from "../src/worker.js";

const config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL:
    process.env.DATABASE_URL ??
    "postgresql://fssa_test:fssa_test_password@localhost:5433/fssa_auto_apply_test",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6380",
  OPERATOR_STATIC_TOKEN: "test-operator-token-123456",
  AGENCY_WEBHOOK_HMAC_SECRET: "test-agency-webhook-secret-123456",
  ACTION_AUDIT_HMAC_SECRET: "test-action-audit-hmac-secret-1234567890"
});

const prisma = new PrismaClient();
const authHeaders = { authorization: `Bearer ${config.OPERATOR_STATIC_TOKEN}` };

async function createCase(app: FastifyInstance, applicantSeed = randomUUID()) {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/applications",
    headers: authHeaders,
    payload: {
      program: "SNAP",
      county: "vigo",
      applicantSeed,
      applicantPayload: { householdSize: 2, firstName: "Test Applicant" }
    }
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { id: string; caseRef: string };
}

describe("FSSA foundational runtime integration", () => {
  let app: FastifyInstance;
  let redis: Redis;

  beforeAll(async () => {
    app = await buildApp({ prisma, config });
    await app.ready();
    redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    await expect(redis.ping()).resolves.toBe("PONG");
  });

  beforeEach(async () => {
    await prisma.auditLog.deleteMany();
    await prisma.eventOutbox.deleteMany();
    await prisma.obligation.deleteMany();
    await prisma.agencyNotice.deleteMany();
    await prisma.consentRecord.deleteMany();
    await prisma.applicationCase.deleteMany();
    await prisma.fssaApplication.deleteMany();
  });

  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await prisma.$disconnect();
  });

  it("1. serves the unauthenticated health route", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "ok", service: "fssa-auto-apply" });
  });

  it("2. rejects operator routes without a bearer token", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/obligations" });
    expect(response.statusCode).toBe(401);
  });

  it("3. rejects operator routes with an invalid bearer token", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/obligations",
      headers: { authorization: "Bearer not-the-token" }
    });
    expect(response.statusCode).toBe(401);
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        AUTH_MODE: "static_dev",
        DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
        REDIS_URL: "redis://localhost:6379",
        OPERATOR_STATIC_TOKEN: "production-static-token-should-fail",
        AGENCY_WEBHOOK_HMAC_SECRET: "production-hmac-secret-should-fail",
        ACTION_AUDIT_HMAC_SECRET: "production-action-audit-secret-should-not-fail"
      })
    ).toThrow();
  });

  it("4. creates a PII-free deterministic case reference and preserves legacy intake", async () => {
    const created = await createCase(app, "resident-seed-0001");
    expect(created.caseRef).toMatch(/^sha256:[a-f0-9]{64}$/);

    const legacy = await app.inject({
      method: "POST",
      url: "/v1/fssa/apply",
      payload: {
        applicantUuid: randomUUID(),
        programType: "SNAP",
        householdSize: 2,
        grossMonthlyIncome: 1200,
        submissionPayload: { householdSize: 2 }
      }
    });
    expect(legacy.statusCode).toBe(201);
  });

  it("5. blocks submission confirmation until active consent is granted", async () => {
    const { id } = await createCase(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/confirm-submission`,
      headers: authHeaders,
      payload: { portalConfirmation: "FSSA-CONF-999" }
    });
    expect(response.statusCode).toBe(409);
  });

  it("6. grants consent and emits a consent-granted outbox event", async () => {
    const { id, caseRef } = await createCase(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents`,
      headers: authHeaders,
      payload: { signatureDigest: "0xabcdef1234567890" }
    });
    expect(response.statusCode).toBe(201);

    const outbox = await prisma.eventOutbox.findMany({ where: { caseRef } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].eventType).toBe("fssa.consent.granted.v1");
    expect(outbox[0].consentActive).toBe(true);
  });

  it("7. confirms submission with consent and emits the submitted milestone", async () => {
    const { id, caseRef } = await createCase(app);
    await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents`,
      headers: authHeaders,
      payload: { signatureDigest: "0x1111222233334444" }
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/confirm-submission`,
      headers: authHeaders,
      payload: { portalConfirmation: "IN-FSSA-2026-0042" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe("SUBMITTED");

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/confirm-submission`,
      headers: authHeaders,
      payload: { portalConfirmation: "IN-FSSA-2026-0042" }
    });
    expect(duplicate.statusCode).toBe(200);

    const event = await prisma.eventOutbox.findFirst({
      where: { caseRef, eventType: "fssa.application.submitted.v1" }
    });
    expect(event).not.toBeNull();
    expect(JSON.stringify(event?.payload)).not.toContain("IN-FSSA-2026-0042");
    expect(
      await prisma.eventOutbox.count({
        where: { caseRef, eventType: "fssa.application.submitted.v1" }
      })
    ).toBe(1);
  });

  it("8. revokes consent and clears outbox target divisions", async () => {
    const { id, caseRef } = await createCase(app);
    const consentResponse = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents`,
      headers: authHeaders,
      payload: { signatureDigest: "0x9999888877776666" }
    });
    const consentId = consentResponse.json().id as string;

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents/${consentId}/revoke`,
      headers: authHeaders
    });
    expect(response.statusCode).toBe(200);

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents/${consentId}/revoke`,
      headers: authHeaders
    });
    expect(duplicate.statusCode).toBe(200);

    const event = await prisma.eventOutbox.findFirst({
      where: { caseRef, eventType: "fssa.consent.revoked.v1" }
    });
    expect(event?.consentActive).toBe(false);
    expect(event?.targetDivisions).toEqual([]);
    expect(
      await prisma.eventOutbox.count({
        where: { caseRef, eventType: "fssa.consent.revoked.v1" }
      })
    ).toBe(1);
  });

  it("9. records an operator notice and updates the case status", async () => {
    const { id, caseRef } = await createCase(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/cases/${id}/notices`,
      headers: authHeaders,
      payload: {
        noticeType: "BENEFIT_APPROVED",
        externalRef: `NOTICE-${randomUUID()}`,
        summary: "Benefit approved"
      }
    });
    expect(response.statusCode).toBe(201);

    const appCase = await prisma.applicationCase.findUnique({ where: { id } });
    expect(appCase?.status).toBe("APPROVED");
    const event = await prisma.eventOutbox.findFirst({
      where: { caseRef, eventType: "fssa.benefit.approved.v1" }
    });
    expect(event).not.toBeNull();
  });

  it("10. creates an obligation linked to a verification notice", async () => {
    const { id } = await createCase(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/cases/${id}/notices`,
      headers: authHeaders,
      payload: {
        noticeType: "VERIFICATION_REQUEST",
        externalRef: `NOTICE-${randomUUID()}`,
        summary: "Submit verification documents",
        obligation: {
          title: "Upload income verification",
          description: "Provide recent pay records",
          dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
        }
      }
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().obligation.title).toBe("Upload income verification");
  });

  it("11. accepts a valid HMAC-signed agency notice", async () => {
    const { caseRef } = await createCase(app);
    const body = JSON.stringify({
      caseRef,
      noticeType: "BENEFIT_APPROVED",
      externalRef: `WEBHOOK-${randomUUID()}`,
      summary: "Energy assistance credit issued"
    });
    const timestamp = String(Math.floor(Date.now() / 1000));

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/agency-notices",
      headers: {
        "content-type": "application/json",
        "x-beast-timestamp": timestamp,
        "x-beast-signature": computeHmacSignature(config.AGENCY_WEBHOOK_HMAC_SECRET, timestamp, body)
      },
      payload: body
    });
    expect(response.statusCode).toBe(201);
  });

  it("12. rejects invalid signatures and stale webhook timestamps", async () => {
    const body = JSON.stringify({
      caseRef: `sha256:${"1".repeat(64)}`,
      noticeType: "BENEFIT_APPROVED",
      externalRef: `BAD-${randomUUID()}`,
      summary: "Should reject"
    });
    const now = Math.floor(Date.now() / 1000);

    const invalidSignature = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/agency-notices",
      headers: {
        "content-type": "application/json",
        "x-beast-timestamp": String(now),
        "x-beast-signature": `sha256=${"0".repeat(64)}`
      },
      payload: body
    });
    expect(invalidSignature.statusCode).toBe(401);

    const staleTimestamp = String(now - config.WEBHOOK_MAX_SKEW_SECONDS - 1);
    const staleSignature = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/agency-notices",
      headers: {
        "content-type": "application/json",
        "x-beast-timestamp": staleTimestamp,
        "x-beast-signature": computeHmacSignature(
          config.AGENCY_WEBHOOK_HMAC_SECRET,
          staleTimestamp,
          body
        )
      },
      payload: body
    });
    expect(staleSignature.statusCode).toBe(401);
  });

  it("13. marks an obligation satisfied through its operator route", async () => {
    const { id } = await createCase(app);
    const notice = await app.inject({
      method: "POST",
      url: `/api/v1/cases/${id}/notices`,
      headers: authHeaders,
      payload: {
        noticeType: "VERIFICATION_REQUEST",
        externalRef: `NOTICE-${randomUUID()}`,
        summary: "Provide residency proof",
        obligation: {
          title: "Utility bill",
          description: "Upload a current utility bill",
          dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        }
      }
    });
    const obligationId = notice.json().obligation.id as string;

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/cases/${id}/obligations/${obligationId}/satisfy`,
      headers: authHeaders
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe("SATISFIED");
  });

  it("14. returns case details including consents, notices, and obligations", async () => {
    const { id } = await createCase(app);
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/applications/${id}`,
      headers: authHeaders
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().id).toBe(id);
    expect(Array.isArray(response.json().obligations)).toBe(true);
  });

  it("15. scans overdue, upcoming, and redetermination deadlines idempotently through BullMQ", async () => {
    const { id, caseRef } = await createCase(app);
    await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/consents`,
      headers: authHeaders,
      payload: { signatureDigest: "0xaaaabbbbccccdddd" }
    });
    const now = new Date();
    const redeterminationDue = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await app.inject({
      method: "POST",
      url: `/api/v1/applications/${id}/confirm-submission`,
      headers: authHeaders,
      payload: {
        portalConfirmation: "FSSA-CONF-REDTERM",
        redeterminationDue: redeterminationDue.toISOString()
      }
    });

    await prisma.obligation.createMany({
      data: [
        {
          caseId: id,
          title: "Past due",
          description: "Already expired",
          dueAt: new Date(now.getTime() - 60 * 60 * 1000)
        },
        {
          caseId: id,
          title: "Upcoming",
          description: "Due in 24 hours",
          dueAt: new Date(now.getTime() + 24 * 60 * 60 * 1000)
        }
      ]
    });

    const queueName = `fssa-test-${randomUUID()}`;
    const queue = new Queue(queueName, { connection: redis });
    const queueEvents = new QueueEvents(queueName, { connection: redis.duplicate() });
    const worker = new Worker(
      queueName,
      async () => runDeadlineScanPass(prisma, now),
      { connection: redis.duplicate(), concurrency: 1 }
    );

    try {
      await queueEvents.waitUntilReady();
      const job = await queue.add("scan", {});
      const result = await job.waitUntilFinished(queueEvents, 10_000);
      expect(result).toEqual({ overdueCount: 1, reminderCount: 1, redeterminationCount: 1 });

      const secondPass = await runDeadlineScanPass(prisma, now);
      expect(secondPass).toEqual({ overdueCount: 0, reminderCount: 1, redeterminationCount: 1 });

      const events = await prisma.eventOutbox.findMany({
        where: {
          caseRef,
          eventType: { in: ["fssa.obligation.overdue.v1", "fssa.deadline.reminder.v1", "fssa.redetermination.due.v1"] }
        }
      });
      expect(events).toHaveLength(3);
    } finally {
      await worker.close();
      await queueEvents.close();
      await queue.obliterate({ force: true });
      await queue.close();
      await redis.del(`bull:${queueName}:id`);
    }
  });
});
