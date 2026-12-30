import { PrismaClient } from "@prisma/client";
import type {
  ResidentIdentityRecord,
  ResidentIdentityRepository,
  ResidentIdentityStatus,
} from "./resident-identity.js";

export class PrismaResidentIdentityRepository
  implements ResidentIdentityRepository
{
  constructor(private readonly prisma: PrismaClient) {
    if (!prisma) {
      throw new Error("A Prisma client is required");
    }
  }

  async findByIssuerSubject(
    issuer: string,
    subject: string
  ): Promise<ResidentIdentityRecord | null> {
    const identity = await this.prisma.residentIdentity.findUnique({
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

    if (!identity) {
      return null;
    }

    return {
      identityId: identity.identityId,
      residentId: identity.residentId,
      issuer: identity.issuer,
      subject: identity.subject,
      status: identity.status as ResidentIdentityStatus,
    };
  }
}
