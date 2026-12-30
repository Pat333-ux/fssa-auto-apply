import { createHmac, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ActionEngineService } from "../intelligence/action-engine/service.js";

export type OutboxEventKind = "OVERDUE" | "72H_REMINDER" | "REDETERMINATION";

export interface OutboxRecord {
  id: string;
  idempotencyKey: string;
  residentId: string;
  obligationId: string;
  program: "SNAP" | "MEDICAID" | "TANF" | "CCDF" | "LIHEAP";
  kind: OutboxEventKind;
  dueAtIso: string;
}

export class ActionEventProcessor {
  constructor(
    private readonly db: PrismaClient,
    private readonly engine: ActionEngineService,
    private readonly hmacSecret: string,
  ) {}

  private scrubKey(rawKey: string): string {
    return createHmac("sha256", this.hmacSecret).update(rawKey).digest("hex");
  }

  public async processOutboxRecord(record: OutboxRecord): Promise<{ status: "processed" | "duplicate" }> {
    const keyDigest = this.scrubKey(record.idempotencyKey);

    const existing = await this.db.processedOutboxEvent.findUnique({
      where: { keyDigest },
      select: { id: true },
    });

    if (existing) {
      return { status: "duplicate" };
    }

    await this.engine.ingestDeadlineEvent({
      residentId: record.residentId,
      obligationId: record.obligationId,
      program: record.program,
      kind: record.kind,
      dueAtIso: record.dueAtIso,
      idempotencyDigest: keyDigest,
    });

    await this.db.processedOutboxEvent.create({
      data: {
        id: randomUUID(),
        outboxId: record.id,
        keyDigest,
        kind: record.kind,
        processedAt: new Date(),
      },
    });

    return { status: "processed" };
  }
}
