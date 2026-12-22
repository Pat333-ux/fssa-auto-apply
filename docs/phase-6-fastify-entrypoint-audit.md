# Phase 6 — Fastify API Entry-Point Audit

## 1. Purpose

This document records the review of the supplied src/index.ts
file and identifies the requirements for integrating the
Resident Action Intelligence runtime into the existing
BEAST 3.0 FSSA API.

This audit is based on the supplied source listing. It does
not establish that the application has compiled or executed
successfully.

## 2. Confirmed Runtime Architecture

The existing API entry point uses:

- Fastify as the HTTP framework.
- Zod for environment validation.
- Node.js ES module conventions.
- A separate application factory.
- A dedicated server startup function.
- Centralized request error handling.
- Graceful shutdown handlers.

## 3. Existing Features

### Environment Configuration

The application validates:

- NODE_ENV
- HOST
- PORT
- LOG_LEVEL

Invalid configuration produces a descriptive startup error.

### Application Factory

buildServer() creates and configures a Fastify instance
without automatically opening a network port.

This supports isolated application testing and future
route-registration integration.

### Existing Endpoints

GET /

Provides basic service information.

GET /health

Provides an HTTP liveness response.

GET /api/v1

Provides API service information.

The health endpoint currently checks HTTP process
responsiveness only. It does not establish database,
Redis, or worker availability.

### Error Handling

The application logs internal errors and returns a
controlled response to API clients.

Authorization headers, cookies, passwords, and token
fields are included in the configured log redaction list.

### Server Lifecycle

startServer() starts Fastify and installs SIGINT and
SIGTERM shutdown handlers.

The main-module check prevents importing the entry point
from automatically starting a network listener.

## 4. Critical Source Correction

The supplied listing begins with an additional declaration:

export async function startServer(): Promise<FastifyInstance> {

A second startServer declaration appears later in the file.

If the first declaration exists in the actual source,
it is invalid and must be removed.

Imports must remain at the top level, before executable
statements and declarations.

The existing startServer implementation should be retained
as the single server startup function.

## 5. Integration Gaps

The following capabilities are not demonstrated by this
entry-point listing:

- Action-intelligence route registration.
- Authentication plugin registration.
- Authorization middleware integration.
- Resident ownership enforcement.
- Prisma connection lifecycle.
- Redis connection lifecycle.
- Database readiness checks.
- Background worker readiness reporting.
- Request schema validation for action endpoints.
- API shutdown coordination with shared resources.

These capabilities must be inspected in their existing
source files before new implementations are added.

## 6. Integration Strategy

The existing buildServer() function should remain the
central application factory.

Future integration should:

1. Preserve existing endpoints.
2. Register existing Fastify plugins in a controlled order.
3. Connect the existing database service.
4. Register authentication and authorization.
5. Register validated action-intelligence routes.
6. Preserve centralized error handling.
7. Coordinate resource cleanup during shutdown.
8. Add readiness checks without misrepresenting liveness.

Do not introduce a second Fastify application.

Do not replace existing services without inspecting them.

## 7. Security Requirements

The integrated API must:

- Authenticate protected requests.
- Enforce role-based authorization.
- Verify resident ownership before exposing case data.
- Validate all incoming request payloads.
- Avoid returning internal exception details.
- Protect sensitive information in logs.
- Prevent unauthorized audit access.
- Preserve audit integrity.

## 8. Validation Requirements

Before accepting this integration:

- Inspect and correct the duplicate declaration if present.
- Run npm run build.
- Run npm test.
- Verify GET /.
- Verify GET /health.
- Verify GET /api/v1.
- Test error-handler behavior.
- Test graceful shutdown.
- Test protected route registration.
- Test database and Redis lifecycle behavior.

Actual command results must be recorded.

## 9. Audit Status

Package configuration: REVIEWED

TypeScript configuration: REVIEWED

Fastify entry point: REVIEWED

Source syntax correction: REQUIRED IF CONFIRMED

Action route registration: PENDING

Authentication integration: PENDING

Database integration: PENDING

Redis integration: PENDING

Worker integration: PENDING

Compilation and testing: PENDING

Production readiness: NOT ESTABLISHED
