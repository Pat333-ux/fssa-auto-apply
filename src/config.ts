import "dotenv/config";
import { z } from "zod";

const developmentOperatorToken = "dev-operator-token-change-me";
const developmentWebhookSecret = "dev-agency-hmac-secret-change-me";
const developmentActionAuditSecret =
  "dev-action-audit-hmac-secret-change-me-32-bytes-minimum";
const developmentActionEngineSecret =
  "dev-action-engine-hmac-secret-change-me-32-bytes-minimum";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    AUTH_MODE: z.literal("static_dev").default("static_dev"),
    PORT: z.coerce.number().int().positive().default(8080),
    HOST: z.string().min(1).default("0.0.0.0"),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().url(),

    OPERATOR_STATIC_TOKEN: z.string().min(16).default(developmentOperatorToken),
    AGENCY_WEBHOOK_HMAC_SECRET: z.string().min(16).default(developmentWebhookSecret),

    ACTION_AUDIT_HMAC_SECRET: z
      .string()
      .min(32, "Action audit HMAC secret must be at least 32 characters")
      .default(developmentActionAuditSecret),

    ACTION_ENGINE_HMAC_SECRET: z
      .string()
      .min(32, "Action engine HMAC secret must be at least 32 characters")
      .default(developmentActionEngineSecret),

    ACTION_ENGINE_RULESET_VERSION: z.string().min(1).default("2.0.0"),

    JWT_SIGNING_SECRET: z
      .string()
      .min(32, "JWT signing secret must be at least 32 characters")
      .optional(),

    JWT_ISSUER: z.string().min(1).optional(),
    JWT_AUDIENCE: z.string().min(1).optional(),

    WEBHOOK_MAX_SKEW_SECONDS: z.coerce.number().int().positive().default(300),
    SOURCE_DIVISION: z.string().min(1).default("DIV_03_FSSA_TERRE_HAUTE")
  })
  .superRefine((config, context) => {
    if (config.NODE_ENV !== "production") return;

    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["AUTH_MODE"],
      message:
        "Production authentication requires the BEAST-issued HS256 authentication implementation"
    });

    if (config.OPERATOR_STATIC_TOKEN === developmentOperatorToken) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["OPERATOR_STATIC_TOKEN"],
        message: "A non-development operator token is required in production"
      });
    }

    if (config.AGENCY_WEBHOOK_HMAC_SECRET === developmentWebhookSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["AGENCY_WEBHOOK_HMAC_SECRET"],
        message: "A non-development webhook secret is required in production"
      });
    }

    if (config.ACTION_AUDIT_HMAC_SECRET === developmentActionAuditSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ACTION_AUDIT_HMAC_SECRET"],
        message: "A non-development action audit HMAC secret is required in production"
      });
    }

    if (config.ACTION_ENGINE_HMAC_SECRET === developmentActionEngineSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ACTION_ENGINE_HMAC_SECRET"],
        message: "A non-development action engine HMAC secret is required in production"
      });
    }

    if (!config.JWT_SIGNING_SECRET) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_SIGNING_SECRET"],
        message: "A JWT signing secret is required in production"
      });
    }

    if (!config.JWT_ISSUER) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_ISSUER"],
        message: "A JWT issuer is required in production"
      });
    }

    if (!config.JWT_AUDIENCE) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_AUDIENCE"],
        message: "A JWT audience is required in production"
      });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return envSchema.parse(env);
}
