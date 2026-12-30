import { describe, expect, it, vi } from "vitest";
import {
  ResidentIdentityService,
  type ResidentIdentityRecord,
  type ResidentIdentityRepository,
} from "../src/services/resident-identity.js";

const activeIdentity: ResidentIdentityRecord = {
  identityId: "identity-001",
  residentId: "resident-001",
  issuer: "https://identity.example.gov",
  subject: "external-subject-001",
  status: "ACTIVE",
};

function createService(
  identity: ResidentIdentityRecord | null
) {
  const repository: ResidentIdentityRepository = {
    findByIssuerSubject: vi.fn().mockResolvedValue(identity),
  };

  return {
    service: new ResidentIdentityService(repository),
    repository,
  };
}

describe("ResidentIdentityService", () => {
  it("resolves an active identity to its resident", async () => {
    const { service, repository } = createService(activeIdentity);

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: true,
      identityId: "identity-001",
      residentId: "resident-001",
    });

    expect(repository.findByIssuerSubject).toHaveBeenCalledWith(
      activeIdentity.issuer,
      activeIdentity.subject
    );
  });

  it("rejects an empty issuer without querying the repository", async () => {
    const { service, repository } = createService(activeIdentity);

    await expect(
      service.resolve(" ", activeIdentity.subject)
    ).resolves.toEqual({
      resolved: false,
      reason: "INVALID_ISSUER",
    });

    expect(repository.findByIssuerSubject).not.toHaveBeenCalled();
  });

  it("rejects an empty subject without querying the repository", async () => {
    const { service, repository } = createService(activeIdentity);

    await expect(
      service.resolve(activeIdentity.issuer, " ")
    ).resolves.toEqual({
      resolved: false,
      reason: "INVALID_SUBJECT",
    });

    expect(repository.findByIssuerSubject).not.toHaveBeenCalled();
  });

  it("rejects an identity that does not exist", async () => {
    const { service } = createService(null);

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: false,
      reason: "IDENTITY_NOT_FOUND",
    });
  });

  it("rejects a disabled identity", async () => {
    const { service } = createService({
      ...activeIdentity,
      status: "DISABLED",
    });

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: false,
      reason: "IDENTITY_DISABLED",
    });
  });

  it("rejects a revoked identity", async () => {
    const { service } = createService({
      ...activeIdentity,
      status: "REVOKED",
    });

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: false,
      reason: "IDENTITY_REVOKED",
    });
  });

  it("rejects an active identity with a missing resident ID", async () => {
    const { service } = createService({
      ...activeIdentity,
      residentId: "",
    });

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: false,
      reason: "IDENTITY_STATUS_INVALID",
    });
  });

  it("rejects an active identity with a missing identity ID", async () => {
    const { service } = createService({
      ...activeIdentity,
      identityId: "",
    });

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).resolves.toEqual({
      resolved: false,
      reason: "IDENTITY_STATUS_INVALID",
    });
  });

  it("propagates repository failures instead of silently resolving", async () => {
    const repository: ResidentIdentityRepository = {
      findByIssuerSubject: vi.fn().mockRejectedValue(
        new Error("Database unavailable")
      ),
    };

    const service = new ResidentIdentityService(repository);

    await expect(
      service.resolve(
        activeIdentity.issuer,
        activeIdentity.subject
      )
    ).rejects.toThrow("Database unavailable");
  });
});
