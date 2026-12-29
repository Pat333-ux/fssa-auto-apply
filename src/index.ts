import "dotenv/config";

import type {
  FastifyError,
  FastifyInstance,
} from "fastify";

import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { prisma } from "./config/db.js";

/**
 * Start the production FSSA application.
 *
 * Uses the same application factory exercised by the
 * foundational runtime integration tests.
 */
export async function startServer(): Promise<FastifyInstance> {
  const config = loadConfig();

  const app = await buildApp({
    prisma,
    config,
  });

  /**
   * Centralized error handling.
   */
  app.setErrorHandler(
    (error: FastifyError, request, reply) => {
      request.log.error(
        {
          err: error,
          requestId: request.id,
        },
        "Unhandled API request error",
      );

      const statusCode =
        error.statusCode &&
        error.statusCode >= 400 &&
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
    },
  );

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
      "BEAST 3.0 FSSA application started",
    );
  } catch (error) {
    app.log.error(
      { err: error },
      "FSSA application startup failed",
    );

    await app.close();
    await prisma.$disconnect();

    throw error;
  }

  let shutdownStarted = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shutdownStarted) {
      return;
    }

    shutdownStarted = true;

    app.log.info(
      { signal },
      "FSSA application shutdown initiated",
    );

    try {
      await app.close();
      await prisma.$disconnect();

      app.log.info(
        "FSSA application shut down successfully",
      );
    } catch (error) {
      app.log.error(
        { err: error },
        "FSSA application shutdown failed",
      );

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
 * Start only when this file is executed directly.
 */
const isMainModule =
  process.argv[1] !== undefined &&
  import.meta.url ===
    pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  startServer().catch((error: unknown) => {
    console.error(
      "Fatal FSSA application startup error:",
      error,
    );

    process.exitCode = 1;
  });
}
