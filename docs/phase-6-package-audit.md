# Phase 6 — Package and Runtime Integration Audit

## 1. Purpose

This document records the package configuration supplied for
the fssa-auto-apply repository and establishes the technical
baseline for Phase 6 integration and runtime validation.

This audit is based on the supplied package.json contents.
It does not certify that the application compiles, passes tests,
connects to its database, or is production-ready.

## 2. Repository Identity

- Repository: fssa-auto-apply
- Package: fssa-auto-apply
- Version: 1.0.0
- Module system: ES Modules
- Language: TypeScript
- Runtime: Node.js
- Application framework: Fastify 5

## 3. Confirmed Dependencies

### Application Runtime

- fastify: ^5.2.1
- fastify-raw-body: ^6.0.3
- dotenv: ^16.4.1
- zod: ^4.6.7
- jose: ^6.0.8

### Database and Persistence

- @prisma/client: 6.12.0
- prisma: 6.12.0

### Background Processing

- bullmq: ^5.40.0
- ioredis: ^5.5.0

### Development and Testing

- typescript: ^5.7.3
- tsx: ^4.19.3
- vitest: ^5.1.2
- @types/node: ^22.13.4

Exact installed versions must be confirmed against package-lock.json.

## 4. Confirmed Application Scripts

| Script | Purpose |
|---|---|
| build | Compile TypeScript |
| start | Start compiled API |
| worker | Start compiled worker |
| dev | Run API in watch mode |
| dev:worker | Run worker in watch mode |
| prisma:generate | Generate Prisma client |
| prisma:migrate | Run development migrations |
| prisma:deploy | Deploy existing migrations |
| test | Execute Vitest |
| test:watch | Run Vitest interactively |

## 5. Integration Decisions

Phase 6 must use the existing application architecture.

1. Fastify is the target HTTP framework.
2. Existing API entry point must be inspected before route registration.
3. Existing worker entry point must be inspected before event integration.
4. Prisma is the target persistence technology.
5. BullMQ and Redis are the target background processing infrastructure.
6. JOSE is available for token verification.
7. Zod is available for request and payload validation.
8. Vitest is the configured test runner.

The Phase 4 and Phase 5 framework-neutral components must be
adapted to these existing technologies rather than duplicated.

## 6. Outstanding Verification

The following items remain unverified:

- TypeScript rootDir and outDir configuration.
- TypeScript strictness and module resolution.
- Actual API entry point and Fastify initialization.
- Actual worker initialization and BullMQ configuration.
- Existing Prisma models and migration history.
- Existing route registration conventions.
- Authentication token verification implementation.
- Existing request validation conventions.
- Vitest configuration and test discovery.
- Package-lock dependency consistency.
- Compatibility of previously supplied Phase 4 and Phase 5 files.

## 7. Required Validation

Before production deployment:

- Run npm ci.
- Generate the Prisma client.
- Run TypeScript compilation.
- Run the complete Vitest suite.
- Validate Prisma schema and migrations.
- Exercise API routes through Fastify.
- Exercise worker processing through BullMQ.
- Verify authorization and resident ownership.
- Verify audit persistence and integrity.
- Test failure recovery and duplicate-event handling.

No validation result is implied by this document.

## 8. Phase 6 Acceptance Criteria

Phase 6 is complete only when:

- Existing application entry points are identified.
- New components are integrated without duplicating existing systems.
- TypeScript compilation succeeds.
- Automated tests execute successfully.
- Database migrations are compatible.
- API and worker integration tests pass.
- Security and audit behavior are verified.
- Outstanding production risks are documented.

## 9. Audit Status

Package inspection: COMPLETE

Runtime inspection: PENDING

Database inspection: PENDING

API integration: PENDING

Worker integration: PENDING

Compilation and testing: PENDING

Production certification: NOT ESTABLISHED
