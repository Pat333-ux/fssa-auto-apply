# Phase 6 — BullMQ Worker Runtime Audit

## 1. Purpose

This document records the review of the supplied src/worker.ts
file and identifies the requirements for integrating the
Resident Action Intelligence processing system.

This is a source review, not evidence of successful compilation,
database execution, or production deployment.

## 2. Confirmed Architecture

The worker uses:

- BullMQ for recurring background jobs.
- Redis through ioredis.
- Prisma for database access.
- Fastify for a separate worker health endpoint.
- Existing configuration from src/config.ts.
- Existing database connection from src/db.ts.

## 3. Existing Queue

Queue name:

fssa-deadline-scanner

Recurring job:

scan-deadlines

Configured interval:

5 minutes

Configured concurrency:

1

The worker registers a recurring deadline scan and processes
the queue using runDeadlineScanPass().

## 4. Existing FSSA Processing

### Overdue Obligations

Finds pending obligations whose due dates have passed.

The worker:

1. Loads the associated application case.
2. Retrieves active consent records.
3. Changes the obligation status to OVERDUE.
4. Creates an outbox event.
5. Uses a deterministic idempotency key.

Event type:

fssa.obligation.overdue.v1

### Upcoming Deadline Reminders

Finds pending obligations due within 72 hours.

Event type:

fssa.deadline.reminder.v1

### Redetermination Reminders

Finds submitted or approved application cases with
redetermination dates inside the reminder window.

Event type:

fssa.redetermination.due.v1

## 5. Consent Protection

The worker checks for granted consent that has not expired.

When consent is not active, target divisions are empty.

This is an important privacy control, but the actual scope
and legal sufficiency of consent must be verified against
the complete application and agency-sharing architecture.

## 6. Idempotency and Outbox

The worker uses deterministic event keys, including:

- obligation-overdue:{obligationId}
- deadline-reminder-72h:{obligationId}
- redetermination-due:{caseId}:{dueAt}

The database upsert prevents duplicate outbox creation
for an existing idempotency key.

The complete outbox delivery and recovery implementation
must still be inspected.

## 7. Source Corrections Required

### Duplicate Main Declaration

The supplied source begins with an additional:

async function main() {

A second main() declaration appears later.

If the first declaration exists in the actual file,
remove it. Imports must be at the top level.

### Outbox Helper Type

createOutboxEvent() currently accepts:

Prisma.TransactionClient

However, the upcoming reminder and redetermination paths
pass the regular PrismaClient.

Review the helper's accepted database interface and make
its type compatible with both transaction and regular
Prisma client contexts without weakening type safety.

### Worker Health Port

The worker health server uses config.PORT.

If the API server and worker share the same host,
they may attempt to bind the same port.

Introduce a separately configured worker health port
after inspecting the existing environment configuration.

### Concurrent Obligation Updates

The overdue scan retrieves candidate records before
performing updates.

Concurrent scans may encounter the same candidate.

Use conditional updates or another concurrency-safe
approach and verify that event creation remains idempotent.

## 8. Action Intelligence Integration

The worker currently handles FSSA deadline scanning.

Future integration should connect durable outbox events
to the Resident Action Intelligence pipeline.

Required capabilities:

- Event normalization.
- Durable event claiming.
- Idempotent processing.
- Retry scheduling.
- Failed-event visibility.
- Action persistence.
- Audit event persistence.
- Recovery after interrupted processing.

The existing deadline scanner should remain intact.

Do not create a competing worker until the existing
queue and outbox architecture has been inspected.

## 9. Required Validation

- Verify source syntax.
- Verify TypeScript compilation.
- Verify Prisma client compatibility.
- Verify Redis connection handling.
- Verify recurring job registration.
- Verify duplicate-event prevention.
- Verify concurrent deadline scans.
- Verify consent filtering.
- Verify worker health endpoint.
- Verify shutdown and reconnection behavior.
- Verify outbox recovery.
- Verify action-event integration.

Actual test results must be recorded.

## 10. Audit Status

Worker architecture: REVIEWED

Deadline scanning: REVIEWED

Redetermination scanning: REVIEWED

Consent filtering: REVIEWED

Outbox idempotency: REVIEWED

Duplicate declaration: CORRECTION REQUIRED IF CONFIRMED

Outbox helper typing: CORRECTION REQUIRED

Health port separation: PENDING

Concurrency validation: PENDING

Action engine integration: PENDING

Production readiness: NOT ESTABLISHED
