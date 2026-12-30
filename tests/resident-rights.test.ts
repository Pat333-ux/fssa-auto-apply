import { describe, expect, it } from "vitest";

import {
  ResidentRightsService,
  ResidentRightsError,
} from "../src/services/resident-rights.js";

import type {
  RightsRequest,
  RightsActor,
  RightsEvent,
  RightsRepository,
  RightsTransaction,
} from "../src/services/resident-rights.js";

const residentId = "11111111-1111-4111-8111-111111111111";
const otherResidentId = "22222222-2222-4222-8222-222222222222";
const workerId = "33333333-3333-4333-8333-333333333333";
const representativeId = "44444444-4444-4444-8444-444444444444";

const fixedNow = new Date("2026-12-28T12:00:00.000Z");

function createRequest(
  overrides: Partial<RightsRequest> = {},
): RightsRequest {
  return {
    requestId: "55555555-5555-4555-8555-555555555555",
    residentId,
    rightType: "REQUEST_ADMINISTRATIVE_REVIEW",
    category: "ADMINISTRATIVE_PROCESS",
    status: "OPEN",
    priority: "NORMAL",
    description: "Request an explanation of an administrative decision.",
    relatedCaseId: null,
    relatedDecisionId: null,
    assignedActorId: null,
    createdAt: "2026-12-20T12:00:00.000Z",
    updatedAt: "2026-12-20T12:00:00.000Z",
    dueAt: "2026-12-25T12:00:00.000Z",
    resolvedAt: null,
    resolutionSummary: null,
    version: 0,
    ...overrides,
  };
}

function createRepository(initial: RightsRequest[] = []) {
  const records = new Map(
    initial.map((request) => [
      request.requestId,
      { ...request },
    ]),
  );

  const events: RightsEvent[] = [];

  const transaction: RightsTransaction = {
    async findByIdForUpdate(requestId) {
      return records.get(requestId) ?? null;
    },

    async insert(request) {
      if (records.has(request.requestId)) {
        throw new Error("Duplicate resident rights request.");
      }
      records.set(request.requestId, { ...request });
    },

    async replace(request) {
      records.set(request.requestId, { ...request });
    },

    async findByResident(id) {
      return [...records.values()].filter(
        (request) => request.residentId === id,
      );
    },

    async findOpenRequests(before) {
      return [...records.values()].filter(
        (request) =>
          !["RESOLVED", "CLOSED"].includes(request.status) &&
          request.dueAt !== null &&
          request.dueAt <= before,
      );
    },

    async appendEvent(event) {
      events.push(event);
    },
  };

  const repository: RightsRepository = {
    async transaction(operation) {
      return operation(transaction);
    },
  };

  return { repository, records, events };
}

function createService(repository: RightsRepository) {
  let sequence = 100;

  return new ResidentRightsService({
    repository,
    clock: () => new Date(fixedNow),
    createId: () =>
      `aaaaaaaa-aaaa-4aaa-8aaa-${String(sequence++).padStart(12, "0")}`,
    defaultDueDays: 5,
  });
}

const residentActor: RightsActor = {
  actorId: residentId,
  actorType: "RESIDENT",
  residentId,
};

const otherResidentActor: RightsActor = {
  actorId: otherResidentId,
  actorType: "RESIDENT",
  residentId: otherResidentId,
};

const caseWorkerActor: RightsActor = {
  actorId: workerId,
  actorType: "CASE_WORKER",
  residentId: null,
};

const representativeActor: RightsActor = {
  actorId: representativeId,
  actorType: "AUTHORIZED_REPRESENTATIVE",
  residentId,
};

const createInput = {
  rightType: "REQUEST_ADMINISTRATIVE_REVIEW",
  category: "ADMINISTRATIVE_PROCESS",
  description: "Please review the administrative decision.",
};

describe("ResidentRightsService", () => {
  it("creates a request using authenticated resident identity", async () => {
    const { repository, records, events } = createRepository();
    const service = createService(repository);

    const result = await service.createRequest({
      actor: residentActor,
      input: createInput,
    });

    expect(result.residentId).toBe(residentId);
    expect(result.status).toBe("OPEN");
    expect(result.priority).toBe("NORMAL");
    expect(result.version).toBe(0);
    expect(result.dueAt).toBe("2027-01-02T12:00:00.000Z");
    expect(records.size).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe("RIGHT_REQUEST_CREATED");
    expect(events[0].newStatus).toBe("OPEN");
  });

  it("rejects staff submitting a resident request", async () => {
    const { repository } = createRepository();
    const service = createService(repository);

    await expect(
      service.createRequest({
        actor: caseWorkerActor,
        input: createInput,
      }),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("allows a resident to retrieve their own request", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    const result = await service.getRequest(
      request.requestId,
      residentActor,
    );

    expect(result.requestId).toBe(request.requestId);
    expect(result.residentId).toBe(residentId);
  });

  it("rejects access to another resident's request", async () => {
    const request = createRequest({ residentId: otherResidentId });
    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.getRequest(request.requestId, residentActor),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("does not grant representative access without authorization", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.getRequest(request.requestId, representativeActor),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("allows staff to view a request", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    const result = await service.getRequest(
      request.requestId,
      caseWorkerActor,
    );

    expect(result.requestId).toBe(request.requestId);
  });

  it("returns only the authenticated resident's requests", async () => {
    const ownRequest = createRequest();
    const otherRequest = createRequest({
      requestId: "66666666-6666-4666-8666-666666666666",
      residentId: otherResidentId,
    });

    const { repository } = createRepository([
      ownRequest,
      otherRequest,
    ]);
    const service = createService(repository);

    const results = await service.getResidentRequests(
      residentId,
      residentActor,
    );

    expect(results).toHaveLength(1);
    expect(results[0].requestId).toBe(ownRequest.requestId);
  });

  it("rejects a resident requesting another resident's list", async () => {
    const { repository } = createRepository();
    const service = createService(repository);

    await expect(
      service.getResidentRequests(otherResidentId, residentActor),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED" });
  });

  it("records administrative acknowledgment as an event", async () => {
    const request = createRequest();
    const { repository, events } = createRepository([request]);
    const service = createService(repository);

    const result = await service.updateRequest({
      actor: caseWorkerActor,
      input: {
        requestId: request.requestId,
        expectedVersion: 0,
        status: "ACKNOWLEDGED",
      },
    });

    expect(result.status).toBe("ACKNOWLEDGED");
    expect(result.version).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe(
      "RIGHT_REQUEST_ACKNOWLEDGED",
    );
  });

  it("does not treat acknowledgment as a waiver of resident rights", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    const result = await service.updateRequest({
      actor: caseWorkerActor,
      input: {
        requestId: request.requestId,
        expectedVersion: 0,
        status: "ACKNOWLEDGED",
      },
    });

    expect(result.status).toBe("ACKNOWLEDGED");
    expect(result).not.toHaveProperty("rightsWaived");
    expect(result).not.toHaveProperty("waiverAccepted");
  });

  it("rejects an update with a stale version", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.updateRequest({
        actor: caseWorkerActor,
        input: {
          requestId: request.requestId,
          expectedVersion: 99,
          status: "ACKNOWLEDGED",
        },
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("rejects an invalid status transition", async () => {
    const request = createRequest({
      status: "CLOSED",
      updatedAt: "2026-12-22T12:00:00.000Z",
      resolvedAt: "2026-12-21T12:00:00.000Z",
      resolutionSummary: "Administrative review completed.",
    });

    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.updateRequest({
        actor: caseWorkerActor,
        input: {
          requestId: request.requestId,
          expectedVersion: 0,
          status: "ACKNOWLEDGED",
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("requires a resolution summary when resolving", async () => {
    const request = createRequest();
    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.updateRequest({
        actor: caseWorkerActor,
        input: {
          requestId: request.requestId,
          expectedVersion: 0,
          status: "RESOLVED",
        },
      }),
    ).rejects.toMatchObject({ code: "RESOLUTION_REQUIRED" });
  });

  it("records a resolution with a summary and timestamp", async () => {
    const request = createRequest();
    const { repository, events } = createRepository([request]);
    const service = createService(repository);

    const result = await service.updateRequest({
      actor: caseWorkerActor,
      input: {
        requestId: request.requestId,
        expectedVersion: 0,
        status: "RESOLVED",
        resolutionSummary: "The administrative review was completed.",
      },
    });

    expect(result.status).toBe("RESOLVED");
    expect(result.resolvedAt).toBe(fixedNow.toISOString());
    expect(result.resolutionSummary).toBe(
      "The administrative review was completed.",
    );
    expect(events[0].eventType).toBe("RIGHT_REQUEST_RESOLVED");
  });

  it("escalates an overdue request and records an event", async () => {
    const request = createRequest();
    const { repository, events } = createRepository([request]);
    const service = createService(repository);

    const result = await service.escalateOverdueRequest(
      request.requestId,
      caseWorkerActor,
    );

    expect(result.priority).toBe("HIGH");
    expect(result.version).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe("RIGHT_REQUEST_ESCALATED");
  });

  it("rejects escalation when a request is not overdue", async () => {
    const request = createRequest({
      dueAt: "2027-01-05T12:00:00.000Z",
    });

    const { repository } = createRepository([request]);
    const service = createService(repository);

    await expect(
      service.escalateOverdueRequest(
        request.requestId,
        caseWorkerActor,
      ),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("does not mutate the original request during an update", async () => {
    const request = createRequest();
    const original = { ...request };

    const { repository } = createRepository([request]);
    const service = createService(repository);

    await service.updateRequest({
      actor: caseWorkerActor,
      input: {
        requestId: request.requestId,
        expectedVersion: 0,
        status: "ACKNOWLEDGED",
      },
    });

    expect(request).toEqual(original);
  });

  it("rejects an invalid authenticated actor", async () => {
    const { repository } = createRepository();
    const service = createService(repository);

    await expect(
      service.createRequest({
        actor: {
          actorId: "not-a-uuid",
          actorType: "RESIDENT",
          residentId,
        },
        input: createInput,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ACTOR" });
  });
});
