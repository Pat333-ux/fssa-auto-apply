import { Prisma, PrismaClient } from "@prisma/client";

import type {
  DeadLetterEvent,
  DeadLetterRecord,
  DeadLetterRepository,
} from "./dead-letter-manager.js";

type PrismaTransaction = Prisma.TransactionClient;

function toDomainRecord(
  row: Prisma.DeadLetterRecordGetPayload<object>,
): DeadLetterRecord {
  return {
    deadLetterId: row.deadLetterId,
    jobId: row.jobId,
    queueName: row.queueName,
    jobType: row.jobType,
    residentId: row.residentId,
    payloadReference: row.payloadReference,
    status: row.status as DeadLetterRecord["status"],
    failureCategory:
      row.failureCategory as DeadLetterRecord["failureCategory"],
    failureCode: row.failureCode,
    failureMessage: row.failureMessage,
    attemptCount: row.attemptCount,
    maximumAttempts: row.maximumAttempts,
    firstFailedAt: row.firstFailedAt.toISOString(),
    lastFailedAt: row.lastFailedAt.toISOString(),
    nextRetryAt: row.nextRetryAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: row.resolvedBy,
    resolutionNote: row.resolutionNote,
    version: row.version,
  };
}

function toPrismaRecord(record: DeadLetterRecord) {
  return {
    jobId: record.jobId,
    queueName: record.queueName,
    jobType: record.jobType,
    residentId: record.residentId,
    payloadReference: record.payloadReference,
    status: record.status,
    failureCategory: record.failureCategory,
    failureCode: record.failureCode,
    failureMessage: record.failureMessage,
    attemptCount: record.attemptCount,
    maximumAttempts: record.maximumAttempts,
    firstFailedAt: new Date(record.firstFailedAt),
    lastFailedAt: new Date(record.lastFailedAt),
    nextRetryAt: record.nextRetryAt
      ? new Date(record.nextRetryAt)
      : null,
    resolvedAt: record.resolvedAt
      ? new Date(record.resolvedAt)
      : null,
    resolvedBy: record.resolvedBy,
    resolutionNote: record.resolutionNote,
    version: record.version,
  };
}

class PrismaDeadLetterTransaction implements DeadLetterRepository {
  constructor(private readonly tx: PrismaTransaction) {}

  async findById(id: string): Promise<DeadLetterRecord | null> {
    const row = await this.tx.deadLetterRecord.findUnique({
      where: { deadLetterId: id },
    });

    return row ? toDomainRecord(row) : null;
  }

  async create(record: DeadLetterRecord): Promise<void> {
    await this.tx.deadLetterRecord.create({
      data: {
        deadLetterId: record.deadLetterId,
        ...toPrismaRecord(record),
      },
    });
  }

  async update(
    id: string,
    expectedVersion: number,
    record: DeadLetterRecord,
  ): Promise<boolean> {
    const result = await this.tx.deadLetterRecord.updateMany({
      where: {
        deadLetterId: id,
        version: expectedVersion,
      },
      data: toPrismaRecord(record),
    });

    return result.count === 1;
  }

  async list(options: {
    status?: DeadLetterRecord["status"];
    queueName?: string;
    limit: number;
    offset: number;
  }): Promise<DeadLetterRecord[]> {
    const rows = await this.tx.deadLetterRecord.findMany({
      where: {
        ...(options.status ? { status: options.status } : {}),
        ...(options.queueName ? { queueName: options.queueName } : {}),
      },
      orderBy: { lastFailedAt: "desc" },
      skip: options.offset,
      take: options.limit,
    });

    return rows.map(toDomainRecord);
  }

  async appendAuditEvent(event: DeadLetterEvent): Promise<void> {
    await this.tx.deadLetterAuditEvent.create({
      data: {
        eventId: event.eventId,
        deadLetterId: event.deadLetterId,
        eventType: event.eventType,
        actorId: event.actorId,
        actorRole: event.actorRole,
        occurredAt: new Date(event.occurredAt),
        details: event.details as Prisma.InputJsonValue,
      },
    });
  }

  async enqueueRetry(input: {
    deadLetterId: string;
    attemptCount: number;
    jobId: string;
    queueName: string;
    jobType: string;
    payloadReference: string;
    runAt: string;
    idempotencyKey: string;
  }): Promise<void> {
    await this.tx.deadLetterRetryOutbox.create({
      data: {
        deadLetterId: input.deadLetterId,
        attemptCount: input.attemptCount,
        jobId: input.jobId,
        queueName: input.queueName,
        jobType: input.jobType,
        payloadReference: input.payloadReference,
        runAt: new Date(input.runAt),
        idempotencyKey: input.idempotencyKey,
      },
    });
  }

  async transaction<T>(
    operation: (repository: DeadLetterRepository) => Promise<T>,
  ): Promise<T> {
    return operation(this);
  }
}

export class PrismaDeadLetterRepository
  implements DeadLetterRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async findById(id: string): Promise<DeadLetterRecord | null> {
    const row = await this.prisma.deadLetterRecord.findUnique({
      where: { deadLetterId: id },
    });

    return row ? toDomainRecord(row) : null;
  }

  async create(record: DeadLetterRecord): Promise<void> {
    await this.prisma.deadLetterRecord.create({
      data: {
        deadLetterId: record.deadLetterId,
        ...toPrismaRecord(record),
      },
    });
  }

  async update(
    id: string,
    expectedVersion: number,
    record: DeadLetterRecord,
  ): Promise<boolean> {
    const result = await this.prisma.deadLetterRecord.updateMany({
      where: {
        deadLetterId: id,
        version: expectedVersion,
      },
      data: toPrismaRecord(record),
    });

    return result.count === 1;
  }

  async list(options: {
    status?: DeadLetterRecord["status"];
    queueName?: string;
    limit: number;
    offset: number;
  }): Promise<DeadLetterRecord[]> {
    const rows = await this.prisma.deadLetterRecord.findMany({
      where: {
        ...(options.status ? { status: options.status } : {}),
        ...(options.queueName ? { queueName: options.queueName } : {}),
      },
      orderBy: { lastFailedAt: "desc" },
      skip: options.offset,
      take: options.limit,
    });

    return rows.map(toDomainRecord);
  }

  async transaction<T>(
    operation: (repository: DeadLetterRepository) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) =>
        operation(new PrismaDeadLetterTransaction(tx)),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}
