
# Phase 5 — Repository Integration Baseline

## 1. Purpose

This document establishes the repository inspection and
integration baseline for BEAST 3.0's FSSA Auto Apply runtime.

It identifies the components that must be inspected before
Resident Action Intelligence is connected to the production
application.

This document is an assessment template. Items marked
UNVERIFIED must be confirmed against the actual repository.

## 2. Repository identity

Repository:

fssa-auto-apply

Organization:

New World Order Health And WellBeing Ministries DAO, LLC

GitHub owner:

Pat333-ux

Primary purpose:

Indiana public-benefits intake, application processing,
case-management workflows, and resident action coordination.

## 3. Known repository structure

The following structure was supplied from the repository overview.

```text
fssa-auto-apply/
├── .github/
│   └── workflows/
├── prisma/
├── src/
├── tests/
├── .dockerignore
├── .gitignore
├── DEPLOYMENT.md
├── Dockerfile
├── README.md
├── docker-compose.test.yml
├── env.example
├── package-lock.json
├── package.json
└── tsconfig.json
```

This is a previously supplied repository snapshot.
Confirm the current GitHub structure before making integration changes.

## 4. Known application capabilities

The supplied README describes:

- FSSA Indiana benefits intake.
- Application and case-management runtime.
- Application routes.
- Consent routes.
- Agency-notice routes.
- Obligation routes.
- BullMQ background worker.
- Deadline and redetermination event scanning.

Known infrastructure references include:

- TypeScript.
- Prisma.
- PostgreSQL.
- Redis.
- Docker.
- Google Cloud Run deployment configuration.

Exact package versions and runtime entry points remain UNVERIFIED.

## 5. Required baseline inspection

Inspect the following files and record their actual contents.

| Component | File or location | Status |
|---|---|---|
| Package dependencies | package.json | UNVERIFIED |
| Lockfile | package-lock.json | UNVERIFIED |
| TypeScript configuration | tsconfig.json | UNVERIFIED |
| Database models | prisma/schema.prisma | UNVERIFIED |
| Migration history | prisma/migrations/ | UNVERIFIED |
| Application entry point | src/ | UNVERIFIED |
| HTTP server | src/ | UNVERIFIED |
| Route registration | src/ | UNVERIFIED |
| Authentication | src/ | UNVERIFIED |
| Authorization | src/ | UNVERIFIED |
| Background workers | src/ | UNVERIFIED |
| Action engine | src/intelligence/action-engine/ | UNVERIFIED |
| Test configuration | package.json / tests/ | UNVERIFIED |
| Deployment configuration | Dockerfile / DEPLOYMENT.md | UNVERIFIED |

Do not mark a component verified until its actual implementation
has been inspected.

## 6. Dependency compatibility

Review the installed dependencies before adding new packages.

Required checks:

- Confirm the installed TypeScript version.
- Confirm the Node.js engine requirement.
- Confirm the Prisma CLI and client versions match.
- Confirm the configured test framework.
- Confirm the HTTP framework.
- Confirm the authentication libraries.
- Confirm BullMQ and Redis compatibility.
- Confirm the package lockfile is synchronized.

Do not introduce a second HTTP framework, ORM, or job queue
without a documented architectural reason.

## 7. Database baseline

Inspect the existing Prisma schema and migration history.

Record:

- Existing application models.
- Existing resident and case references.
- Existing consent models.
- Existing agency-notice models.
- Existing obligation models.
- Existing audit models.
- Existing event-outbox models.
- Existing indexes and unique constraints.
- Existing migration names and order.

Integration requirements:

1. Preserve existing production models.
2. Avoid duplicate resident or case entities.
3. Reuse established identifiers where appropriate.
4. Verify foreign-key relationships.
5. Confirm migration compatibility.
6. Verify transaction boundaries.
7. Document any schema changes.

The previously supplied Resident Action Intelligence schema
must be compared with the actual repository schema before adoption.

## 8. Runtime baseline

Identify the actual application startup sequence.

Document:

- Main server entry point.
- Configuration loading.
- Database initialization.
- Redis initialization.
- Route registration.
- Middleware registration.
- Worker startup.
- Graceful shutdown.
- Error handling.

The action engine must be initialized through the established
application lifecycle.

Avoid creating a separate application process unless the
architecture requires one.

## 9. Route baseline

Inspect existing API routes.

Record:

- Route prefix.
- HTTP framework.
- Authentication middleware.
- Authorization middleware.
- Request validation approach.
- Error response format.
- API versioning convention.
- Rate-limiting implementation.

The proposed action routes must follow the repository's existing
route conventions.

Prevent route collisions with existing application and
case-management endpoints.

## 10. Background processing baseline

Inspect existing BullMQ workers and queues.

Record:

- Queue names.
- Job names.
- Retry configuration.
- Backoff configuration.
- Job identifiers.
- Idempotency mechanisms.
- Failed-job handling.
- Worker concurrency.
- Shutdown behavior.

Resident Action Intelligence background processing should reuse
existing queue infrastructure where appropriate.

Do not create duplicate deadline or redetermination workers.

## 11. Security baseline

Review:

- Token verification.
- Issuer and audience validation.
- Token expiration.
- Role assignment.
- Resident ownership verification.
- Sensitive-data handling.
- Secret management.
- Audit access.
- Request validation.
- Rate limiting.

A role claim must come from a trusted identity provider or
server-controlled authorization source.

Never trust resident ownership information supplied solely
by the client.

## 12. Test baseline

Identify the actual test commands from package.json.

Establish a baseline for:

- TypeScript compilation.
- Existing unit tests.
- Existing integration tests.
- Database test setup.
- Redis test setup.
- API tests.
- Worker tests.

Run the existing test suite before making integration changes.

Record failures that existed before Phase 5 work separately
from failures introduced by new changes.

## 13. Deployment baseline

Inspect:

- Dockerfile.
- docker-compose.test.yml.
- DEPLOYMENT.md.
- GitHub Actions workflows.
- Cloud Run configuration.
- Environment variable requirements.
- Health checks.
- Database migration procedure.

Confirm that local test configuration does not accidentally
reference production services or credentials.

## 14. Integration decision register

Every proposed integration change must have a documented decision.

| Decision | Required evidence |
|---|---|
| Reuse an existing service | Existing implementation inspected |
| Add a new service | Existing service cannot meet requirement |
| Change database schema | Migration and compatibility review |
| Add a dependency | Version and security review |
| Add an API route | Existing route conventions reviewed |
| Add a background worker | Existing queues and jobs reviewed |
| Change authentication | Identity and security review |

## 15. Baseline acceptance criteria

The repository baseline is accepted when:

- [ ] Current repository structure is confirmed.
- [ ] package.json and package-lock.json are reviewed.
- [ ] TypeScript configuration is reviewed.
- [ ] Existing Prisma schema is reviewed.
- [ ] Migration history is reviewed.
- [ ] Application startup entry point is identified.
- [ ] HTTP framework is identified.
- [ ] Existing route registration is identified.
- [ ] Authentication implementation is identified.
- [ ] Authorization implementation is identified.
- [ ] Background queue architecture is identified.
- [ ] Existing test commands are identified.
- [ ] Deployment configuration is reviewed.
- [ ] Existing test failures are documented.

## 16. Integration gate

No new production integration should proceed until the relevant
existing implementation has been inspected.

Where information is unavailable, retain the UNVERIFIED status.

Do not replace existing files based on assumptions.

## 17. Baseline completion statement

This document establishes the repository inspection standard
for Phase 5.

Its purpose is to ensure that Resident Action Intelligence
becomes part of the existing FSSA application runtime rather
than a disconnected collection of modules.

The baseline must be updated with actual repository findings
before integration is approved.
