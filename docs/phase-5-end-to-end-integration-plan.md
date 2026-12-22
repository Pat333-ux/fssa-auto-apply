
# Phase 5 — End-to-End Integration and Production Readiness

## 1. Mission

Phase 5 integrates and validates the Resident Action Intelligence
system within the existing FSSA Auto Apply runtime.

The objective is to establish a reliable, testable workflow from
resident intake through action detection, recommendation,
authorization, lifecycle management, and audit persistence.

This phase prioritizes integration and verification over adding
unnecessary new functionality.

## 2. Phase objectives

The phase has ten objectives:

1. Establish the current repository implementation baseline.
2. Verify the existing application runtime and dependency structure.
3. Connect Resident Action Intelligence to the application services.
4. Connect persistent storage to the action lifecycle.
5. Register protected API routes with the actual HTTP server.
6. Integrate authentication and authorization.
7. Implement reliable event and background processing.
8. Establish operational observability and health checks.
9. Execute end-to-end and security integration tests.
10. Produce a deployment readiness assessment.

## 3. Integration architecture

The intended processing flow is:

Resident Intake
    |
    v
Application Runtime
    |
    v
Case and Notice Processing
    |
    v
Resident Action Detection
    |
    v
Priority and Recommendation Engines
    |
    v
Action Validation
    |
    v
Authorization
    |
    v
Action Lifecycle Management
    |
    v
Persistent PostgreSQL Records
    |
    v
Audit Event Persistence
    |
    v
Resident and Authorized Operator API

Background workers may process deadlines, redeterminations,
notifications, and other eligible events.

All processing must preserve the existing FSSA application runtime.

## 4. Repository baseline assessment

Before integrating new modules, inspect:

- package.json
- package-lock.json
- tsconfig.json
- Prisma schema
- Existing Prisma migrations
- Existing HTTP server entry point
- Existing route registration
- Authentication implementation
- Authorization implementation
- Existing action engine files
- Existing database repositories
- Existing worker and queue configuration
- Existing test commands
- Existing deployment configuration

Record the actual files, exports, dependencies, and entry points.

Do not assume that previously supplied example modules are
already connected to the running application.

## 5. Integration rules

All integration work must follow these rules:

### 5.1 Preserve existing functionality

Do not replace existing application routes, database models,
workers, or services without reviewing their current behavior.

Prefer additive changes and backward-compatible interfaces.

### 5.2 One source of truth

The production application must use one authoritative action
service and one authoritative persistence implementation.

Avoid maintaining competing in-memory and database-backed
versions of the same production records.

### 5.3 Authentication boundaries

All protected routes must use the configured authentication
provider.

A principal must not be trusted merely because a request body
contains a user ID or resident reference.

### 5.4 Authorization boundaries

Every protected resource operation must enforce server-side
authorization.

Resident ownership must be resolved using trusted database
relationships.

### 5.5 Audit requirements

Important state changes must produce durable audit events.

Audit writes must not silently disappear when an application
process restarts or a worker fails.

### 5.6 Event reliability

Background processing must support:

- Idempotency.
- Retry policies.
- Duplicate event protection.
- Failure visibility.
- Dead-letter or equivalent recovery handling.
- Correlation identifiers.

## 6. End-to-end workflow requirements

The integrated system must support the following workflow:

1. A resident application or case event enters the system.
2. The event is validated.
3. Eligible action conditions are evaluated.
4. The priority engine calculates action priority.
5. The recommendation engine creates a recommendation.
6. Validation rules evaluate the proposed action.
7. The system determines whether human review is required.
8. The action is persisted.
9. An authorized user retrieves the action.
10. The user completes, dismisses, or approves the action where
    permitted.
11. The lifecycle transition is persisted.
12. An audit event is recorded.
13. The resulting action history can be retrieved and verified.

The workflow must be tested using non-production test records.

## 7. Database integration requirements

Verify that:

- Prisma schema and SQL migrations agree.
- All required models exist.
- Foreign-key relationships are correct.
- Unique constraints are enforced.
- Audit sequence allocation is concurrency-safe.
- Transaction boundaries are appropriate.
- Database errors are handled safely.
- Existing FSSA records remain unaffected.

Do not deploy an unverified schema replacement.

## 8. API integration requirements

Connect the action routes to the actual HTTP framework.

Verify:

- Route registration.
- Request validation.
- Response contracts.
- Authentication middleware.
- Authorization middleware.
- Error handling.
- Request correlation.
- Rate limiting.
- Logging.
- API versioning.

Document any route conflicts with existing endpoints.

## 9. Operational observability

The application should expose operational information including:

- Application health.
- Database connectivity.
- Redis connectivity where required.
- Worker health.
- Queue backlog.
- Failed job count.
- Action processing failures.
- Audit persistence failures.
- Authentication failures.
- Authorization denials.

Monitoring must not expose unnecessary resident information.

## 10. Testing strategy

Testing must include:

### Unit tests
- Priority engine.
- Recommendation engine.
- Action validation.
- Lifecycle transitions.
- Audit integrity.

### Integration tests
- Database persistence.
- Authentication.
- Authorization.
- Route registration.
- Action service integration.
- Background event processing.

### End-to-end tests
- Resident action creation.
- Action retrieval.
- Action recommendation.
- Authorized completion.
- Authorized approval.
- Dismissal.
- Audit history retrieval.
- Audit integrity verification.

### Failure tests
- Database unavailable.
- Redis unavailable.
- Duplicate event.
- Concurrent update.
- Invalid identity.
- Unauthorized resident access.
- Audit write failure.
- Worker restart.

## 11. Deployment readiness

Before production release, establish evidence of:

- Successful TypeScript compilation.
- Successful required automated tests.
- Valid Prisma schema.
- Successful migration review.
- Successful end-to-end workflow.
- Verified security controls.
- Operational monitoring.
- Database backup.
- Recovery and rollback procedures.

A deployment readiness decision must be based on actual
execution results, not documentation alone.

## 12. Phase deliverables

The planned ten-file sequence is:

1. Phase 5 integration plan.
2. Repository integration baseline.
3. Action engine runtime adapter.
4. Action persistence integration.
5. HTTP route registration.
6. Authentication and authorization integration.
7. Reliable event processing.
8. Health and observability endpoints.
9. End-to-end integration tests.
10. Production readiness report.

Each file must be reviewed against the actual repository
structure before it is treated as production-ready.

## 13. Completion criteria

Phase 5 is complete when the action-intelligence workflow
operates through the actual application runtime, persists
its records, enforces access controls, produces verifiable
audit history, and passes the required integration tests.

## 14. Final objective

The goal is not simply to create additional source files.

The goal is to make BEAST 3.0 function as an integrated,
reliable, secure, and accountable resident-services platform.
