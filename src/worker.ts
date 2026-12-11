import { Queue, Worker } from "bullmq";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { Prisma, PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.js";
import { canonicalJson, sha256Prefixed } from "./crypto.js";
import { prisma } from "./db.js";

export const FSSA_SCANNER_QUEUE = "fssa-deadline-scanner";
const SCAN_INTERVAL_MS = 5 * 60 * 1000;
const REMINDER_WINDOW_MS = 72 * 60 * 60 * 1000;

function activeConsentWhere(now: Date) {
  return {
    status: "GRANTED" as const,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }]
  };
}

async function createOutboxEvent(
  tx: Prisma.TransactionClient,
  event: {
    eventType: string;
    idempotencyKey: string;
    caseRef: string;
    program: "SNAP" | "MEDICAID" | "TANF" | "CCDF" | "LIHEAP";
    targetDivisions: string[];
    consentActive: boolean;
    urgency: string;
    payload: Prisma.InputJsonObject;
  }
) {
  await tx.eventOutbox.upsert({
    where: { idempotencyKey: event.idempotencyKey },
    update: {},
    create: {
      ...event,
      payloadHash: sha256Prefixed(canonicalJson(event.payload))
    }
  });
}

export async function runDeadlineScanPass(db: PrismaClient, now = new Date()) {
  const reminderCutoff = new Date(now.getTime() + REMINDER_WINDOW_MS);
  const activeConsent = activeConsentWhere(now);

  const overdueCandidates = await db.obligation.findMany({
    where: {
      status: "PENDING",
      dueAt: { lt: now }
    },
    include: {
      applicationCase: {
        include: { consents: { where: activeConsent } }
      }
    }
  });

  for (const obligation of overdueCandidates) {
    await db.$transaction(async (tx) => {
      await tx.obligation.update({
        where: { id: obligation.id },
        data: { status: "OVERDUE" }
      });

      const consentActive = obligation.applicationCase.consents.length > 0;
      const payload: Prisma.InputJsonObject = {
        obligationId: obligation.id,
        dueAt: obligation.dueAt.toISOString()
      };

      await createOutboxEvent(tx, {
        eventType: "fssa.obligation.overdue.v1",
        idempotencyKey: `obligation-overdue:${obligation.id}`,
        caseRef: obligation.applicationCase.caseRef,
        program: obligation.applicationCase.program,
        targetDivisions: consentActive ? obligation.applicationCase.targetDivisions : [],
        consentActive,
        urgency: "HIGH",
        payload
      });
    });
  }

  const upcomingCandidates = await db.obligation.findMany({
    where: {
      status: "PENDING",
      dueAt: { gte: now, lte: reminderCutoff }
    },
    include: {
      applicationCase: {
        include: { consents: { where: activeConsent } }
      }
    }
  });

  for (const obligation of upcomingCandidates) {
    const consentActive = obligation.applicationCase.consents.length > 0;
    const payload: Prisma.InputJsonObject = {
      obligationId: obligation.id,
      dueAt: obligation.dueAt.toISOString()
    };

    await createOutboxEvent(db, {
      eventType: "fssa.deadline.reminder.v1",
      idempotencyKey: `deadline-reminder-72h:${obligation.id}`,
      caseRef: obligation.applicationCase.caseRef,
      program: obligation.applicationCase.program,
      targetDivisions: consentActive ? obligation.applicationCase.targetDivisions : [],
      consentActive,
      urgency: "NORMAL",
      payload
    });
  }

  const redeterminationCandidates = await db.applicationCase.findMany({
    where: {
      status: { in: ["SUBMITTED", "APPROVED"] },
      redeterminationDue: { gte: now, lte: reminderCutoff }
    },
    include: { consents: { where: activeConsent } }
  });

  for (const appCase of redeterminationCandidates) {
    if (!appCase.redeterminationDue) continue;

    const consentActive = appCase.consents.length > 0;
    const dueAt = appCase.redeterminationDue.toISOString();
    const payload: Prisma.InputJsonObject = { dueAt };

    await createOutboxEvent(db, {
      eventType: "fssa.redetermination.due.v1",
      idempotencyKey: `redetermination-due:${appCase.id}:${dueAt}`,
      caseRef: appCase.caseRef,
      program: appCase.program,
      targetDivisions: consentActive ? appCase.targetDivisions : [],
      consentActive,
      urgency: "NORMAL",
      payload
    });
  }

  return {
    overdueCount: overdueCandidates.length,
    reminderCount: upcomingCandidates.length,
    redeterminationCount: redeterminationCandidates.length
  };
}

async function main() {
  const config = loadConfig();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const health = Fastify({ logger: config.NODE_ENV !== "test" });
  health.get("/health", async () => ({ status: "ok", service: "fssa-auto-apply-worker" }));
  const queue = new Queue(FSSA_SCANNER_QUEUE, { connection });
  let worker: Worker | undefined;

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await worker?.close();
    await queue.close();
    await connection.quit();
    await health.close();
    await prisma.$disconnect();
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  try {
    await queue.add(
      "scan-deadlines",
      {},
      {
        repeat: { every: SCAN_INTERVAL_MS },
        jobId: "periodic-fssa-deadline-scan"
      }
    );

    worker = new Worker(
      FSSA_SCANNER_QUEUE,
      async () => runDeadlineScanPass(prisma),
      { connection, concurrency: 1 }
    );
    worker.on("error", (error) => console.error("FSSA deadline worker error:", error));

    await health.listen({ port: config.PORT, host: config.HOST });
    console.log("fssa-auto-apply BullMQ worker started.");
  } catch (error) {
    await shutdown();
    throw error;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main().catch((error: unknown) => {
    console.error("Worker failed to start:", error);
    process.exitCode = 1;
  });
}
