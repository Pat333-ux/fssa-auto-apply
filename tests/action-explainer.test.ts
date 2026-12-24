
import { describe, expect, it, vi } from "vitest";

import {
  ActionExplainerService,
  ActionExplainerError,
} from "../src/services/action-explainer.js";

import type {
  ActionExplanationRepository,
  ActionExplanationAuditWriter,
} from "../src/services/action-explainer.js";

import type {
  ActionExplanation,
} from "../src/services/action-explainer.js";

function createExplanation(
  overrides: Partial<ActionExplanation> = {},
): ActionExplanation {
  return {
    explanationId: "explanation-001",
    residentId: "resident-001",
    actionId: "action-001",
    actionType: "DOCUMENT_REQUESTED",
    title: "Additional information requested",
    explanation:
      "Additional information is needed to continue reviewing this request.",
    nextSteps: [
      "Review the requested information.",
      "Submit the required documents.",
    ],
    createdAt: "2026-12-24T12:00:00.000Z",
    version: 1,
    ...overrides,
  } as ActionExplanation;
}

function createRepository(
  initial: ActionExplanation[] = [],
): ActionExplanationRepository {
  const records = new Map(
    initial.map((record) => [
      record.explanationId,
      record,
    ]),
  );

  return {
    async create(record) {
      if (records.has(record.explanationId)) {
        throw new Error("Duplicate explanation identifier");
      }

      records.set(record.explanationId, record);
      return record;
    },

    async findById(explanationId) {
      return records.get(explanationId) ?? null;
    },

    async findByResident(residentId) {
      return [...records.values()].filter(
        (record) => record.residentId === residentId,
      );
    },
  } as ActionExplanationRepository;
}

function createAuditWriter(): ActionExplanationAuditWriter {
  return {
    write: vi.fn(async () => undefined),
  };
}

function createService(
  repository: ActionExplanationRepository,
  auditWriter: ActionExplanationAuditWriter,
) {
  return new ActionExplainerService({
    repository,
    auditWriter,
    idGenerator: () => "generated-explanation-id",
    clock: () => new Date("2026-12-24T12:00:00.000Z"),
  });
}

const residentActor = {
  actorId: "resident-001",
  role: "resident",
  residentId: "resident-001",
};

const caseWorkerActor = {
  actorId: "worker-001",
  role: "case_worker",
  residentId: "resident-001",
};

describe("ActionExplainerService", () => {
  it("creates an explanation for an administrative action", async () => {
    const repository = createRepository();
    const auditWriter = createAuditWriter();

    const service = createService(
      repository,
      auditWriter,
    );

    const result = await service.createExplanation(
      {
        residentId: "resident-001",
        actionId: "action-001",
        actionType: "DOCUMENT_REQUESTED",
        title: "Additional information requested",
        explanation:
          "Additional information is needed to continue reviewing this request.",
        nextSteps: [
          "Review the requested information.",
          "Submit the required documents.",
        ],
      },
      caseWorkerActor,
    );

    expect(result.residentId).toBe("resident-001");
    expect(result.actionId).toBe("action-001");
    expect(result.nextSteps).toHaveLength(2);
    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("rejects a resident creating an explanation for another resident", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    await expect(
      service.createExplanation(
        {
          residentId: "resident-002",
          actionId: "action-002",
          actionType: "DOCUMENT_REQUESTED",
          title: "Additional information requested",
          explanation: "Please provide additional information.",
          nextSteps: ["Submit the requested documents."],
        },
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ActionExplainerError);
  });

  it("allows a resident to retrieve their own explanation", async () => {
    const record = createExplanation();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getExplanation(
      record.explanationId,
      residentActor,
    );

    expect(result?.explanationId).toBe(
      record.explanationId,
    );
  });

  it("rejects a resident retrieving another resident's explanation", async () => {
    const record = createExplanation({
      residentId: "resident-002",
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await expect(
      service.getExplanation(
        record.explanationId,
        residentActor,
      ),
    ).rejects.toBeInstanceOf(ActionExplainerError);
  });

  it("allows an authorized case worker to retrieve an assigned resident's explanation", async () => {
    const record = createExplanation();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getExplanation(
      record.explanationId,
      caseWorkerActor,
    );

    expect(result?.residentId).toBe("resident-001");
  });

  it("records explanation creation in the audit writer", async () => {
    const auditWriter = createAuditWriter();

    const service = createService(
      createRepository(),
      auditWriter,
    );

    await service.createExplanation(
      {
        residentId: "resident-001",
        actionId: "action-001",
        actionType: "DOCUMENT_REQUESTED",
        title: "Additional information requested",
        explanation: "Please provide additional information.",
        nextSteps: ["Submit the requested documents."],
      },
      caseWorkerActor,
    );

    expect(auditWriter.write).toHaveBeenCalledTimes(1);
  });

  it("does not mutate an existing explanation", async () => {
    const record = createExplanation();
    const original = { ...record };

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    await service.getExplanation(
      record.explanationId,
      residentActor,
    );

    expect(record).toEqual(original);
  });

  it("returns null when an explanation does not exist", async () => {
    const service = createService(
      createRepository(),
      createAuditWriter(),
    );

    const result = await service.getExplanation(
      "missing-explanation",
      residentActor,
    );

    expect(result).toBeNull();
  });

  it("preserves understandable next steps in the explanation", async () => {
    const record = createExplanation({
      nextSteps: [
        "Review the notice.",
        "Contact your assigned case worker.",
        "Submit the requested documents.",
      ],
    });

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getExplanation(
      record.explanationId,
      residentActor,
    );

    expect(result?.nextSteps).toEqual([
      "Review the notice.",
      "Contact your assigned case worker.",
      "Submit the requested documents.",
    ]);
  });

  it("does not turn an explanation into a final eligibility decision", async () => {
    const record = createExplanation();

    const service = createService(
      createRepository([record]),
      createAuditWriter(),
    );

    const result = await service.getExplanation(
      record.explanationId,
      residentActor,
    );

    expect(result).not.toHaveProperty("eligibilityDecision");
    expect(result).not.toHaveProperty("benefitApproval");
    expect(result).not.toHaveProperty("benefitDenial");
  });
});
