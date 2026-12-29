import { describe, expect, it, vi } from "vitest";

import {
  ActionExplainerService,
  ExplanationInputSchema,
} from "../src/services/action-explainer.js";

import type {
  ExplanationInput,
} from "../src/services/action-explainer.js";

const baseInput: ExplanationInput = {
  actionId: "action-001",
  residentId: "resident-001",
  category: "DOCUMENT_REQUEST",
  actionCode: "DOCUMENT_REQUESTED",
  actionLabel: "Additional information requested",
  effectiveAt: "2026-12-28T09:00:00.000Z",
  audience: "RESIDENT",
  status: "REQUIRES_INFORMATION",
  reasons: [
    {
      code: "MISSING_DOCUMENT",
      title: "Document required",
      description: "Additional information is needed to continue processing.",
      source: "POLICY_RULE",
      sourceReference: "POLICY-001",
    },
  ],
  nextSteps: [
    {
      label: "Submit the requested documents.",
      description: "Provide the outstanding documents for review.",
      dueAt: "2027-01-10T17:00:00.000Z",
      required: true,
    },
  ],
  contactInstructions: "Contact your assigned case worker if you need help.",
  appealInformation: "You may request a review if you disagree with an applicable decision.",
  policyReferences: [
    {
      title: "Document Verification Policy",
      reference: "POLICY-001",
    },
  ],
  generatedAt: "2026-12-28T09:05:00.000Z",
};

describe("ActionExplainerService", () => {
  it("generates an explanation from a valid action input", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result.actionId).toBe("action-001");
    expect(result.audience).toBe("RESIDENT");
    expect(result.heading).toBe(
      "An update about your benefits or services",
    );
    expect(result.explanationVersion).toBe("1.0.0");
  });

  it("provides a clear summary of the action status", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result.summary).toBe(
      "Additional information is needed before processing can continue.",
    );
    expect(result.whatHappened).toContain(
      "Additional information requested: Additional information is needed before processing can continue.",
    );
  });

  it("preserves the reasons and their source references", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result.whyItHappened).toEqual([
      {
        reasonCode: "MISSING_DOCUMENT",
        explanation:
          "Additional information is needed to continue processing.",
        source: "POLICY_RULE",
        sourceReference: "POLICY-001",
      },
    ]);
  });

  it("preserves understandable next steps and deadlines", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result.whatHappensNext).toEqual([
      {
        step: "Submit the requested documents.",
        details: "Provide the outstanding documents for review.",
        dueAt: "2027-01-10T17:00:00.000Z",
        required: true,
      },
    ]);
  });

  it("preserves contact instructions, appeal information, and policy references", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result.contactInstructions).toBe(
      baseInput.contactInstructions,
    );
    expect(result.appealInformation).toBe(
      baseInput.appealInformation,
    );
    expect(result.policyReferences).toEqual(
      baseInput.policyReferences,
    );
  });

  it("uses audience-specific administrative wording", async () => {
    const service = new ActionExplainerService();

    const representativeResult = await service.explain({
      ...baseInput,
      audience: "AUTHORIZED_REPRESENTATIVE",
    });

    const oversightResult = await service.explain({
      ...baseInput,
      audience: "OVERSIGHT",
    });

    const caseWorkerResult = await service.explain({
      ...baseInput,
      audience: "CASE_WORKER",
    });

    expect(representativeResult.heading).toBe(
      "Resident benefits and services update",
    );
    expect(oversightResult.heading).toBe(
      "Administrative action explanation",
    );
    expect(caseWorkerResult.heading).toBe(
      "DOCUMENT REQUEST action update",
    );
  });

  it("records an audit event when an audit dependency is provided", async () => {
    const record = vi.fn().mockResolvedValue(undefined);

    const service = new ActionExplainerService({
      audit: { record },
    });

    await service.explain(baseInput);

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      actionId: "action-001",
      residentId: "resident-001",
      audience: "RESIDENT",
      generatedAt: "2026-12-28T09:05:00.000Z",
      explanationVersion: "1.0.0",
    });
  });

  it("does not require an audit dependency", async () => {
    const service = new ActionExplainerService();

    await expect(
      service.explain(baseInput),
    ).resolves.toMatchObject({
      actionId: "action-001",
      explanationVersion: "1.0.0",
    });
  });

  it("rejects invalid explanation input", async () => {
    const service = new ActionExplainerService();

    await expect(
      service.explain({
        ...baseInput,
        actionId: "",
      } as ExplanationInput),
    ).rejects.toThrow();
  });

  it("validates the input using the exported schema", () => {
    expect(
      ExplanationInputSchema.safeParse(baseInput).success,
    ).toBe(true);

    expect(
      ExplanationInputSchema.safeParse({
        ...baseInput,
        status: "UNKNOWN_STATUS",
      }).success,
    ).toBe(false);
  });

  it("does not turn an explanation into a final eligibility decision", async () => {
    const service = new ActionExplainerService();

    const result = await service.explain(baseInput);

    expect(result).not.toHaveProperty("eligibilityDecision");
    expect(result).not.toHaveProperty("benefitApproval");
    expect(result).not.toHaveProperty("benefitDenial");
  });
});
