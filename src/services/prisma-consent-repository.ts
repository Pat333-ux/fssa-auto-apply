import { Prisma, PrismaClient } from "@prisma/client";

import type {
  ConsentRecord,
  ConsentRepository,
  ConsentTransaction,
  ConsentAuditEvent,
  ConsentRecordAdapter,
} from "./consent-lifecycle.js";

type PrismaTransaction = Prisma.TransactionClient;

function toConsentRecord(row: {
  consentId: string;
  residentId: string;
  contractVersion: string;
  purpose: string;
  programs: string[];
  permissions: string[];
  recipient: string;
  status: string;
  issuedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  revokedAt: Date | null;
}): ConsentRecord {
  return {
    consentId: row.consentId,
    residentId: row.residentId,
    contractVersion: row.contractVersion,
    purpose: row.purpose,
    scope: {
      programs: row.programs,
      permissions: row.permissions,
      recipient: row.recipient,
    },
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.revokedAt
      ? { revokedAt: row.revokedAt.toISOString() }
      : {}),
  } as ConsentRecord;
}

function toPrismaData(record: ConsentRecord) {
  return {
    consentId: record.consentId,
    residentId: record.residentId,
    contractVersion: record.contractVersion,
    purpose: record.purpose as never,
    programs: record.scope.programs as never,
    permissions: record.scope.permissions as never,
    recipient: record.scope.recipient as never,
    status: record.status as never,
    issuedAt: new Date(record.issuedAt),
    expiresAt: new Date(record.expiresAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    revokedAt: record.revokedAt
      ? new Date(record.revokedAt)
      : null,
  };
}

class PrismaConsentTransaction
  implements ConsentTransaction
{
  constructor(private readonly tx: PrismaTransaction) {}

  async findByIdForUpdate(
    consentId: string,
  ): Promise<ConsentRecord | null> {
    const locked = await this.tx.$queryRaw<
      Array<{ consent_id: string }>
    >`
      SELECT consent_id
      FROM resident_consents
      WHERE consent_id = ${consentId}
      FOR UPDATE
    `;

    if (locked.length === 0) {
      return null;
    }

    const row = await this.tx.residentConsent.findUnique({
      where: { consentId },
    });

    return row ? toConsentRecord(row) : null;
  }

  async findByResident(
    residentId: string,
  ): Promise<ConsentRecord[]> {
    const rows = await this.tx.residentConsent.findMany({
      where: { residentId },
      orderBy: { createdAt: "desc" },
    });

    return rows.map(toConsentRecord);
  }

  async insertIfNoActiveConflict(
    record: ConsentRecord,
    now: string,
  ): Promise<boolean> {
    const lockKey = [
      record.residentId,
      record.purpose,
      record.scope.recipient,
    ].join(":");

    await this.tx.$queryRaw<Array<{ locked: number }>>`
      SELECT 1 AS locked
      FROM (
        SELECT pg_advisory_xact_lock(
          hashtextextended(${lockKey}, 0)
        )
      ) AS advisory_lock
    `;

    const existing =
      await this.tx.residentConsent.findFirst({
        where: {
          residentId: record.residentId,
          purpose: record.purpose as never,
          recipient: record.scope.recipient as never,
          status: "ACTIVE",
          expiresAt: { gt: new Date(now) },
        },
        select: { consentId: true },
      });

    if (existing) {
      return false;
    }

    await this.tx.residentConsent.create({
      data: toPrismaData(record),
    });

    return true;
  }

  async replace(record: ConsentRecord): Promise<void> {
    await this.tx.residentConsent.update({
      where: { consentId: record.consentId },
      data: {
        status: record.status as never,
        updatedAt: new Date(record.updatedAt),
        revokedAt: record.revokedAt
          ? new Date(record.revokedAt)
          : null,
      },
    });
  }

  async appendAudit(
    event: ConsentAuditEvent,
  ): Promise<void> {
    await this.tx.residentConsentAuditEvent.create({
      data: {
        consentId: event.consentId,
        residentId: event.residentId,
        action: event.action as never,
        occurredAt: new Date(event.occurredAt),
        actorId: event.actorId,
        reason: event.reason ?? null,
      },
    });
  }
}

export class PrismaConsentRepository
  implements ConsentRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async transaction<T>(
    operation: (
      transaction: ConsentTransaction,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) =>
        operation(new PrismaConsentTransaction(tx)),
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}

export class DefaultConsentRecordAdapter
  implements ConsentRecordAdapter
{
  inspect(record: ConsentRecord) {
    return {
      id: record.consentId,
      residentId: record.residentId,
      status: record.status,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt ?? null,
    };
  }

  revoke(
    record: ConsentRecord,
    revokedAt: string,
  ): ConsentRecord {
    return {
      ...record,
      status: "REVOKED",
      revokedAt,
      updatedAt: revokedAt,
    };
  }

  expire(
    record: ConsentRecord,
    expiredAt = new Date().toISOString(),
  ): ConsentRecord {
    return {
      ...record,
      status: "EXPIRED",
      revokedAt: undefined,
      updatedAt: expiredAt,
    };
  }
}
