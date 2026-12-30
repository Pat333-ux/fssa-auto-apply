import { Queue, QueueEvents, Worker } from "bullmq";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { Prisma, PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.js";
import { canonicalJson, sha256Prefixed } from "./crypto.js";
import { prisma } from "./db.js";
import { ActionAuditRepository } from "./intelligence/action-engine/persistence/action-audit.repository.js";
import { ActionAuditService } from "./intelligence/action-engine/persistence/action-audit.service.js";
import { AuditIntegrityMonitor } from "./intelligence/action-engine/persistence/audit-integrity-monitor.js";

export const FSSA_SCANNER_QUEUE = "fssa-deadline-scanner";
const SCAN_INTERVAL_MS = 5 * 60 * 1000;
const AUDIT_VERIFY_INTERVAL_MS = 5 * 60 * 1000;

const AUDIT_VERIFY_STALE_AFTER_MS =
  AUDIT_VERIFY_INTERVAL_MS * 2;

export interface FssaQueueJobCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

export class QueueStallTracker {
  private totalStalled = 0;
  private lastStalledAt: string | null = null;

  recordStalled(at = new Date()): void {
    this.totalStalled += 1;
    this.lastStalledAt = at.toISOString();
  }

  snapshot() {
    return {
      totalStalled: this.totalStalled,
      lastStalledAt: this.lastStalledAt
    };
  }
}

export function getQueueHealth(
  counts: FssaQueueJobCounts,
  stalled: ReturnType<QueueStallTracker["snapshot"]>
) {
  const validCounts = Object.values(counts).every(
    (count) => Number.isSafeInteger(count) && count >= 0
  );

  const validStalledCount =
    Number.isSafeInteger(stalled.totalStalled) &&
    stalled.totalStalled >= 0;

  const healthy =
    validCounts &&
    validStalledCount &&
    counts.failed === 0 &&
    stalled.totalStalled === 0;

  return {
    status: healthy ? "HEALTHY" as const : "DEGRADED" as const,
    healthy,
    queue: counts,
    stalled,
    checkedAt: new Date().toISOString()
  };
}

export function getAuditIntegrityHealth(
  result: Awaited<ReturnType<AuditIntegrityMonitor["run"]>> | undefined,
  now = Date.now()
) {
  if (!result) {
    return {
      status: "UNKNOWN" as const,
      valid: false,
      stale: true,
      message: "Audit integrity verification has not run yet"
    };
  }

  const checkedAtMs = Date.parse(result.checkedAt);
  const ageMs = now - checkedAtMs;

  const stale =
    !Number.isFinite(checkedAtMs) ||
    ageMs < 0 ||
    ageMs > AUDIT_VERIFY_STALE_AFTER_MS;

  return {
    ...result,
    status: stale ? "STALE" as const : result.status,
    valid: !stale && result.valid,
    stale,
    ...(stale
      ? { message: "Audit integrity verification is stale" }
      : {})
  };
}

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


export interface FssaWorkerJob {
  name: string;
}

export interface FssaWorkerDependencies {
  runDeadlineScan: () => Promise<unknown>;
  verifyAuditIntegrity: () => Promise<unknown>;
}

export type FssaWorkerJobName =
  | "scan-deadlines"
  | "verify-audit-integrity";

export interface WorkerJobExecutionState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  consecutiveFailures: number;
  totalSuccesses: number;
  totalFailures: number;
  lastError: string | null;
}

export type WorkerExecutionSnapshot = Record<
  FssaWorkerJobName,
  WorkerJobExecutionState
>;

function createInitialJobState(): WorkerJobExecutionState {
  return {
    lastAttemptAt: null,
    lastSuccessAt: null,
    consecutiveFailures: 0,
    totalSuccesses: 0,
    totalFailures: 0,
    lastError: null
  };
}

export class WorkerExecutionTracker {
  private readonly states: WorkerExecutionSnapshot = {
    "scan-deadlines": createInitialJobState(),
    "verify-audit-integrity": createInitialJobState()
  };

  constructor(private readonly clock: () => Date = () => new Date()) {}

  async run<T>(
    jobName: FssaWorkerJobName,
    operation: () => Promise<T>
  ): Promise<T> {
    const state = this.states[jobName];
    state.lastAttemptAt = this.clock().toISOString();

    try {
      const result = await operation();

      state.lastSuccessAt = this.clock().toISOString();
      state.consecutiveFailures = 0;
      state.totalSuccesses += 1;
      state.lastError = null;

      return result;
    } catch (error) {
      state.consecutiveFailures += 1;
      state.totalFailures += 1;
      state.lastError = "Job execution failed";

      // Preserve the original error for BullMQ retry handling.
      throw error;
    }
  }

  snapshot(): WorkerExecutionSnapshot {
    return {
      "scan-deadlines": { ...this.states["scan-deadlines"] },
      "verify-audit-integrity": {
        ...this.states["verify-audit-integrity"]
      }
    };
  }
}

export const WORKER_JOB_STALE_AFTER_MS =
  Math.max(SCAN_INTERVAL_MS, AUDIT_VERIFY_INTERVAL_MS) * 2;

export function getWorkerExecutionHealth(
  snapshot: WorkerExecutionSnapshot,
  now = Date.now()
) {
  const jobs = Object.entries(snapshot).map(([name, state]) => {
    const lastSuccessMs = state.lastSuccessAt
      ? Date.parse(state.lastSuccessAt)
      : Number.NaN;

    const ageMs = Number.isFinite(lastSuccessMs)
      ? now - lastSuccessMs
      : null;

    const stale =
      ageMs === null ||
      ageMs < 0 ||
      ageMs > WORKER_JOB_STALE_AFTER_MS;

    return {
      name,
      ...state,
      stale,
      ageMs
    };
  });

  const hasFailures = jobs.some(
    (job) => job.consecutiveFailures > 0
  );

  const hasNeverSucceeded = jobs.some(
    (job) => job.lastSuccessAt === null
  );

  const hasStaleJob = jobs.some((job) => job.stale);

  const status = hasFailures
    ? "DEGRADED"
    : hasNeverSucceeded
      ? "UNKNOWN"
      : hasStaleJob
        ? "STALE"
        : "HEALTHY";

  return {
    status,
    healthy: status === "HEALTHY",
    checkedAt: new Date(now).toISOString(),
    staleAfterMs: WORKER_JOB_STALE_AFTER_MS,
    jobs
  };
}


export function createFssaWorkerProcessor(
  dependencies: FssaWorkerDependencies,
  executionTracker = new WorkerExecutionTracker()
) {
  return async (job: FssaWorkerJob): Promise<unknown> => {
    switch (job.name) {
      case "scan-deadlines":
        return executionTracker.run(
          "scan-deadlines",
          dependencies.runDeadlineScan
        );

      case "verify-audit-integrity":
        return executionTracker.run(
          "verify-audit-integrity",
          dependencies.verifyAuditIntegrity
        );

      default:
        throw new Error(`Unsupported FSSA worker job: ${job.name}`);
    }
  };
}

async function main() {
  const config = loadConfig();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const health = Fastify({ logger: config.NODE_ENV !== "test" });
  const queue = new Queue(FSSA_SCANNER_QUEUE, { connection });
  const queueEvents = new QueueEvents(FSSA_SCANNER_QUEUE, {
    connection: connection.duplicate()
  });
  const stallTracker = new QueueStallTracker();

  queueEvents.on("stalled", ({ jobId }) => {
    stallTracker.recordStalled();
    console.warn("FSSA queue job stalled:", { jobId });
  });

  queueEvents.on("error", (error) => {
    console.error("FSSA queue events error:", error);
  });

  const auditRepository = new ActionAuditRepository(prisma, {
    hmacSecret: config.ACTION_AUDIT_HMAC_SECRET,
    maxRecordsPerAction: 100
  });
  const auditService = new ActionAuditService(auditRepository);
  const auditMonitor = new AuditIntegrityMonitor(auditService);

  let latestAuditIntegrity:
    | Awaited<ReturnType<typeof auditMonitor.run>>
    | undefined;

  const executionTracker = new WorkerExecutionTracker();

  health.get("/health", async () => ({
    status: "ok",
    service: "fssa-auto-apply-worker"
  }));

  health.get("/health/audit-integrity", async (_request, reply) => {
    const result = getAuditIntegrityHealth(latestAuditIntegrity);

    if (result.status !== "HEALTHY") {
      return reply.code(503).send(result);
    }

    return reply.code(200).send(result);
  });

  health.get("/health/queue", async (_request, reply) => {
    try {
      const counts = await queue.getJobCounts(
        "waiting",
        "active",
        "delayed",
        "failed"
      );

      const result = getQueueHealth({
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        delayed: counts.delayed ?? 0,
        failed: counts.failed ?? 0
      }, stallTracker.snapshot());

      if (!result.healthy) {
        return reply.code(503).send(result);
      }

      return reply.code(200).send(result);
    } catch {
      return reply.code(503).send({
        status: "UNKNOWN",
        healthy: false,
        message: "Queue health inspection failed"
      });
    }
  });

  health.get("/health/worker", async (_request, reply) => {
    const result = getWorkerExecutionHealth(executionTracker.snapshot());

    if (!result.healthy) {
      return reply.code(503).send(result);
    }

    return reply.code(200).send(result);
  });

  let worker: Worker | undefined;

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await worker?.close();
    await queueEvents.close();
    await queue.close();
    await connection.quit();
    await health.close();
    await prisma.$disconnect();
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());

  try {
    await queueEvents.waitUntilReady();

    await queue.add(
      "scan-deadlines",
      {},
      {
        repeat: { every: SCAN_INTERVAL_MS },
        jobId: "periodic-fssa-deadline-scan"
      }
    );

    await queue.add(
      "verify-audit-integrity",
      {},
      {
        repeat: { every: AUDIT_VERIFY_INTERVAL_MS },
        jobId: "periodic-audit-integrity-verification"
      }
    );

    worker = new Worker(
      FSSA_SCANNER_QUEUE,
      createFssaWorkerProcessor({
        runDeadlineScan: () => runDeadlineScanPass(prisma),
        verifyAuditIntegrity: async () => {
          const result = await auditMonitor.run();
          latestAuditIntegrity = result;

          if (result.status !== "HEALTHY") {
            console.warn("Audit integrity monitor reported:", {
              status: result.status,
              failureCategory: result.failureCategory,
              failedSequence: result.failedSequence
            });
          }

          return result;
        }
      }, executionTracker),
      { connection, concurrency: 1 }
    );
    worker.on("error", (error) => console.error("FSSA worker error:", error));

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
