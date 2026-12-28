
import { z } from "zod";

export const ExplanationAudienceSchema = z.enum([
  "RESIDENT",
  "AUTHORIZED_REPRESENTATIVE",
  "CASE_WORKER",
  "AGENCY_WORKER",
  "OVERSIGHT",
]);

export const ExplanationCategorySchema = z.enum([
  "APPLICATION",
  "ELIGIBILITY",
  "BENEFIT_AMOUNT",
  "DOCUMENT_REQUEST",
  "VERIFICATION",
  "PAYMENT",
  "CASE_STATUS",
  "APPEAL",
  "SERVICE_REFERRAL",
  "ADMINISTRATIVE_ACTION",
]);

export const ExplanationReasonSchema = z.object({
  code: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2000),
  source: z.enum([
    "POLICY_RULE",
    "CASE_DATA",
    "DOCUMENT",
    "SYSTEM_VALIDATION",
    "AUTHORIZED_REVIEWER",
  ]),
  sourceReference: z.string().trim().max(256).nullable().default(null),
});

export const ExplanationInputSchema = z.object({
  actionId: z.string().trim().min(1).max(128),
  residentId: z.string().trim().min(1).max(128),
  category: ExplanationCategorySchema,
  actionCode: z.string().trim().min(1).max(100),
  actionLabel: z.string().trim().min(1).max(200),
  effectiveAt: z.string().datetime({ offset: true }),
  audience: ExplanationAudienceSchema,
  status: z.enum([
    "PENDING",
    "APPROVED",
    "DENIED",
    "DEFERRED",
    "CANCELLED",
    "REQUIRES_INFORMATION",
    "UNDER_REVIEW",
  ]),
  reasons: z.array(ExplanationReasonSchema).min(1).max(50),
  nextSteps: z.array(
    z.object({
      label: z.string().trim().min(1).max(200),
      description: z.string().trim().min(1).max(1000),
      dueAt: z.string().datetime({ offset: true }).nullable().default(null),
      required: z.boolean().default(false),
    }),
  ).max(30),
  contactInstructions: z.string().trim().max(2000).nullable().default(null),
  appealInformation: z.string().trim().max(3000).nullable().default(null),
  policyReferences: z.array(
    z.object({
      title: z.string().trim().min(1).max(200),
      reference: z.string().trim().min(1).max(256),
    }),
  ).max(30).default([]),
  generatedAt: z.string().datetime({ offset: true }),
});

export const ExplanationOutputSchema = z.object({
  actionId: z.string(),
  audience: ExplanationAudienceSchema,
  heading: z.string(),
  summary: z.string(),
  whatHappened: z.array(z.string()),
  whyItHappened: z.array(
    z.object({
      reasonCode: z.string(),
      explanation: z.string(),
      source: ExplanationReasonSchema.shape.source,
      sourceReference: z.string().nullable(),
    }),
  ),
  whatHappensNext: z.array(
    z.object({
      step: z.string(),
      details: z.string(),
      dueAt: z.string().nullable(),
      required: z.boolean(),
    }),
  ),
  contactInstructions: z.string().nullable(),
  appealInformation: z.string().nullable(),
  policyReferences: z.array(
    z.object({
      title: z.string(),
      reference: z.string(),
    }),
  ),
  generatedAt: z.string().datetime({ offset: true }),
  explanationVersion: z.literal("1.0.0"),
});

export type ExplanationInput = z.infer<
  typeof ExplanationInputSchema
>;

export type ExplanationOutput = z.infer<
  typeof ExplanationOutputSchema
>;

export interface ActionExplanationAudit {
  record(input: {
    actionId: string;
    residentId: string;
    audience: z.infer<typeof ExplanationAudienceSchema>;
    generatedAt: string;
    explanationVersion: string;
  }): Promise<void>;
}

export interface ActionExplainerDependencies {
  audit?: ActionExplanationAudit;
}

const STATUS_SUMMARIES: Record<
  ExplanationInput["status"],
  string
> = {
  PENDING: "This action is waiting for processing.",
  APPROVED: "This action has been approved.",
  DENIED: "This action was not approved.",
  DEFERRED: "A decision has been postponed.",
  CANCELLED: "This action has been cancelled.",
  REQUIRES_INFORMATION:
    "Additional information is needed before processing can continue.",
  UNDER_REVIEW: "This action is currently under review.",
};

function audienceHeading(
  category: ExplanationInput["category"],
  audience: ExplanationInput["audience"],
): string {
  if (audience === "RESIDENT") {
    return "An update about your benefits or services";
  }

  if (audience === "AUTHORIZED_REPRESENTATIVE") {
    return "Resident benefits and services update";
  }

  if (audience === "OVERSIGHT") {
    return "Administrative action explanation";
  }

  return `${category.replaceAll("_", " ")} action update`;
}

function formatReason(
  reason: ExplanationInput["reasons"][number],
): ExplanationOutput["whyItHappened"][number] {
  return {
    reasonCode: reason.code,
    explanation: reason.description,
    source: reason.source,
    sourceReference: reason.sourceReference,
  };
}

function formatNextStep(
  step: ExplanationInput["nextSteps"][number],
): ExplanationOutput["whatHappensNext"][number] {
  return {
    step: step.label,
    details: step.description,
    dueAt: step.dueAt,
    required: step.required,
  };
}

export class ActionExplainerService {
  private readonly audit?: ActionExplanationAudit;

  constructor(dependencies: ActionExplainerDependencies = {}) {
    this.audit = dependencies.audit;
  }

  async explain(
    rawInput: ExplanationInput,
  ): Promise<ExplanationOutput> {
    const input = ExplanationInputSchema.parse(rawInput);

    const output = ExplanationOutputSchema.parse({
      actionId: input.actionId,
      audience: input.audience,
      heading: audienceHeading(
        input.category,
        input.audience,
      ),
      summary: STATUS_SUMMARIES[input.status],
      whatHappened: [
        `${input.actionLabel}: ${STATUS_SUMMARIES[input.status]}`,
        `Effective date: ${input.effectiveAt}`,
      ],
      whyItHappened: input.reasons.map(formatReason),
      whatHappensNext: input.nextSteps.map(formatNextStep),
      contactInstructions: input.contactInstructions,
      appealInformation: input.appealInformation,
      policyReferences: input.policyReferences,
      generatedAt: input.generatedAt,
      explanationVersion: "1.0.0",
    });

    if (this.audit) {
      await this.audit.record({
        actionId: input.actionId,
        residentId: input.residentId,
        audience: input.audience,
        generatedAt: input.generatedAt,
        explanationVersion: output.explanationVersion,
      });
    }

    return output;
  }
}
