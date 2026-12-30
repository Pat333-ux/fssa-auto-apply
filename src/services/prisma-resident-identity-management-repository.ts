import { Prisma, PrismaClient } from "@prisma/client";
import type {
  ResidentIdentityRecord,
  ResidentIdentityStatus,
} from "./resident-identity.js";
import type {
  IdentityManagementTransaction,
  ResidentIdentityAuditEvent,
  ResidentIdentityManagementRepository,
} from "./resident-identity-management.js";

type PrismaTransaction = Prisma.TransactionClient;

function toIdentityRecord(
  record: {
    identityId: string;
    residentId: string;
    issuer: string;
    subject: string;
    status: string;
  },
): ResidentIdentityRecord {
  return {
    identityId: record.identityId,
    residentId: record.residentId,
    issuer: record.issuer,
    subject: record.subject,
    status: record.status as ResidentIdentityStatus,
  };
}

class PrismaIdentityManagementTransaction
  implements IdentityManagementTransaction
{
  constructor(private readonly tx: PrismaTransaction) {}

  async findByIssuerSubjectForUpdate(
    issuer: string,
    subject: string,
  ): Promise<ResidentIdentityRecord | null> {
    // Serialize creation attempts for the same external identity.
    const lockKey = JSON.stringify([issuer, subject]);

    await this.tx.$queryRaw<Array<{ locked: number }>>`
      SELECT 1 AS locked
      FROM (
        SELECT pg_advisory_xact_lock(
          hashtextextended(${lockKey}, 0)
        )
      ) AS advisory_lock
    `;

    const identity = await this.tx.residentIdentity.findUnique({
      where: {
        issuer_subject: {
          issuer,
          subject,
        },
      },
      select: {
        identityId: true,
        residentId: true,
        issuer: true,
        subject: true,
        status: true,
      },
    });

    return identity ? toIdentityRecord(identity) : null;
  }

  async findByIdentityIdForUpdate(
    identityId: string,
  ): Promise<ResidentIdentityRecord | null> {
    const locked = await this.tx.$queryRaw<
      Array<{ identity_id: string }>
    >`
      SELECT identity_id
      FROM resident_identities
      WHERE identity_id = ${identityId}
      FOR UPDATE
    `;

    if (locked.length === 0) {
      return null;
    }

    const identity = await this.tx.residentIdentity.findUnique({
      where: { identityId },
      select: {
        identityId: true,
        residentId: true,
        issuer: true,
        subject: true,
        status: true,
      },
    });

    return identity ? toIdentityRecord(identity) : null;
  }

  async createIdentity(input: {
    residentId: string;
    issuer: string;
    subject: string;
  }): Promise<ResidentIdentityRecord | null> {
    try {
      const identity = await this.tx.residentIdentity.create({
        data: {
          residentId: input.residentId,
          issuer: input.issuer,
          subject: input.subject,
        },
        select: {
          identityId: true,
          residentId: true,
          issuer: true,
          subject: true,
          status: true,
        },
      });

      return toIdentityRecord(identity);
    } catch (error) {
      // The database unique constraint remains the final safeguard
      // against duplicate issuer/subject pairs.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return null;
      }

      throw error;
    }
  }

  async updateStatus(
    identityId: string,
    status: ResidentIdentityStatus,
    occurredAt: string,
  ): Promise<void> {
    const timestamp = new Date(occurredAt);

    await this.tx.residentIdentity.update({
      where: { identityId },
      data: {
        status: status as never,
        updatedAt: timestamp,
        ...(status === "DISABLED"
          ? { disabledAt: timestamp }
          : {}),
        ...(status === "REVOKED"
          ? { revokedAt: timestamp }
          : {}),
      },
    });
  }

  async appendAudit(
    event: ResidentIdentityAuditEvent,
  ): Promise<void> {
    await this.tx.residentIdentityAuditEvent.create({
      data: {
        identityId: event.identityId,
        residentId: event.residentId,
        action: event.action as never,
        occurredAt: new Date(event.occurredAt),
        actorId: event.actorId,
        reason: event.reason ?? null,
      },
    });
  }
}

export class PrismaResidentIdentityManagementRepository
  implements ResidentIdentityManagementRepository
{
  constructor(private readonly prisma: PrismaClient) {
    if (!prisma) {
      throw new Error("A Prisma client is required");
    }
  }

  async transaction<T>(
    operation: (
      transaction: IdentityManagementTransaction,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) =>
        operation(
          new PrismaIdentityManagementTransaction(tx),
        ),
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}
