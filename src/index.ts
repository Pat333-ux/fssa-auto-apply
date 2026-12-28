
import "dotenv/config";

import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";

import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";

/**
 * Environment configuration
 *
 * Keep runtime configuration validated and centralized.
 */
const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  HOST: z.string().min(1).default("0.0.0.0"),

  PORT: z.preprocess(
    (value) => (value === "" || value === undefined ? 3000 : value),
    z.coerce.number().int().min(1).max(65535),
  ),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .optional(),
});

export type RuntimeConfig = z.infer<typeof environmentSchema>;

export function loadRuntimeConfig(
  environment: NodeJS.ProcessEnv = process.env,
): RuntimeConfig {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid runtime configuration: ${details}`);
  }

  return result.data;
}

/**
 * Application construction
 *
 * Exported separately so integration and test code can create
 * the application without automatically opening a network port.
 */
export function buildServer(
  options: FastifyServerOptions = {},
): FastifyInstance {
  const config = loadRuntimeConfig();

  const app = Fastify({
    logger: {
      level:
        config.LOG_LEVEL ??
        (config.NODE_ENV === "production" ? "info" : "debug"),
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "password",
        "token",
        "accessToken",
        "refreshToken",
      ],
    },
    trustProxy: false,
    disableRequestLogging: false,
    ...options,
  });

  /**
   * Centralized error handling.
   *
   * Internal exception details are not returned to API clients.
   */
  app.setErrorHandler((error: FastifyError, request, reply) => {
    request.log.error(
      {
        err: error,
        requestId: request.id,
      },
      "Unhandled API request error",
    );

    const statusCode =
      error.statusCode && error.statusCode >= 400 &&
      error.statusCode < 500
        ? error.statusCode
        : 500;

    return reply.status(statusCode).send({
      success: false,
      error:
        statusCode >= 500
          ? "Internal server error"
          : error.message,
      requestId: request.id,
    });
  });

  /**
   * Liveness endpoint.
   *
   * This confirms that the HTTP process is responding.
   * It does not certify database or Redis availability.
   */
  app.get("/health", async () => {
    return {
      success: true,
      service: "fssa-auto-apply",
      status: "alive",
      environment: config.NODE_ENV,
      timestamp: new Date().toISOString(),
    };
  });

  /**
   * API information endpoint.
   */
  app.get("/api/v1", async () => {
    return {
      success: true,
      service: "BEAST 3.0 FSSA Runtime",
      apiVersion: "1.0.0",
      status: "operational",
    };
  });

  /**
   * Root endpoint.
   */
  app.get("/", async () => {
    return {
      service: "BEAST 3.0 FSSA Civic Governance Runtime",
      status: "running",
      health: "/health",
      api: "/api/v1",
    };
  });

  return app;
}

/**
 * Server startup
 */
export async function startServer(): Promise<FastifyInstance> {
  const config = loadRuntimeConfig();
  const app = buildServer();

  try {
    await app.listen({
      host: config.HOST,
      port: config.PORT,
    });

    app.log.info(
      {
        host: config.HOST,
        port: config.PORT,
        environment: config.NODE_ENV,
      },
      "BEAST 3.0 FSSA API server started",
    );
  } catch (error) {
    app.log.error({ err: error }, "API startup failed");
    await app.close();
    throw error;
  }

  let shutdownStarted = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shutdownStarted) {
      return;
    }

    shutdownStarted = true;

    app.log.info({ signal }, "API shutdown initiated");

    try {
      await app.close();
      app.log.info("API server shut down successfully");
    } catch (error) {
      app.log.error({ err: error }, "API shutdown failed");
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  return app;
}

/**
 * Start only when this file is the executed application entry point.
 * Importing buildServer() from tests will not start a network server.
 */
const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  startServer().catch((error: unknown) => {
    console.error("Fatal API startup error:", error);
    process.exitCode = 1;
  });
}
