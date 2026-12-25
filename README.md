# BEAST 3.0 — FSSA Civic Governance & Benefits Administration Engine

**A resident-centered public-benefits modernization and service-coordination platform.**

Maintained by **New World Order Health And WellBeing Ministries DAO, LLC**

---

## 1. Project Overview

The BEAST 3.0 FSSA Engine is a developing software platform designed to modernize public-benefit service coordination, resident action management, deadline awareness, and administrative accountability.

The project focuses on building an integrated architecture that can organize service events, identify resident obligations, generate actionable recommendations, support human review, and maintain traceable operational records.

The objective is to create a more coordinated, transparent, reliable, and resident-centered approach to public-service administration.

**Important:** This is an independent software development project. It is not an official Indiana Family and Social Services Administration (FSSA) system and does not represent an endorsement by the State of Indiana.

## 2. Primary Objectives

- Improve coordination of resident services.
- Organize benefits-related events and obligations.
- Identify approaching deadlines and urgent actions.
- Generate structured recommendations.
- Preserve human oversight and authorization.
- Maintain auditable action histories.
- Reduce duplicate event processing.
- Support secure integration with external systems.
- Establish a scalable foundation for future public-service modernization.

## 3. Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Application runtime |
| TypeScript | Application development |
| Fastify | HTTP API framework |
| PostgreSQL | Relational database |
| Prisma | Database ORM and schema management |
| Redis | Queue and background-processing infrastructure |
| BullMQ | Asynchronous job processing |
| JOSE | Authentication and token handling |
| HMAC | Integrity and webhook verification |

The project uses an ECMAScript module architecture with TypeScript NodeNext module resolution.

## 4. System Architecture

The engine is organized into several cooperating layers.

### API Runtime

Provides the backend application entry point, route registration, configuration, middleware, and service interfaces.

### Action Intelligence Engine

Processes incoming service events and coordinates the creation, prioritization, recommendation, and lifecycle management of resident actions.

### Priority Engine

Evaluates action urgency using configured deadline and category rules.

Current priority levels include:

- CRITICAL
- HIGH
- NORMAL
- LOW

### Recommendation Engine

Creates structured recommendations with explanations and ruleset version information.

Critical and high-priority recommendations are designed to require human review.

### Action Lifecycle Engine

Defines permitted action status transitions, including:

- DETECTED
- PENDING_REVIEW
- RECOMMENDED
- APPROVED
- IN_PROGRESS
- COMPLETED
- DISMISSED
- EXPIRED

Lifecycle transitions are subject to authorization and validation rules.

### Audit and Accountability Layer

Provides architecture for recording action events, decision history, correlation identifiers, and audit information.

### Event Processing Layer

Receives and processes supported operational events, with idempotency and duplicate-event protection under development.

### Background Processing

Redis and BullMQ provide the configured foundation for asynchronous tasks and worker execution.

## 5. Supported Event Categories

The current runtime architecture defines the following event categories:

- APPLICATION_SUBMITTED
- AGENCY_NOTICE_RECEIVED
- OBLIGATION_CREATED
- DEADLINE_APPROACHING
- REDETERMINATION_DUE

These event types provide the foundation for future integrations with benefits-related and resident-service systems.

## 6. Resident Protection and Governance

The system is being developed around the following principles:

**Human oversight:** Automated recommendations do not independently establish final government eligibility or replace authorized human decisions.

**Role-based authorization:** Actions are subject to permissions associated with the actor and operational role.

**Auditability:** The architecture supports traceable records of decisions, transitions, and processing events.

**Privacy-conscious design:** Unnecessary resident-identifying information should not be stored.

**Event reliability:** Idempotency controls are intended to prevent duplicate processing.

**Accountability:** Administrative actions should have an identifiable authorization and supporting reason where required.

## 7. Database Architecture

The project uses Prisma with PostgreSQL.

The schema includes models for resident actions, recommendations, lifecycle transitions, audit events, and related processing records.

### Action Processed Event Ledger

The `ActionProcessedEvent` model has been added to the Prisma schema.

It is designed to support:

- Unique event identifiers.
- Unique idempotency digests.
- Correlation identifiers.
- Source-system identification.
- Event occurrence timestamps.
- Persistence timestamps.
- Database indexes for efficient event lookup.

The database migration and runtime integration remain outstanding.

## 8. Current Development Status

The following table distinguishes implemented development components from work that still requires integration or verification.

| Component | Status |
|---|---|
| Node.js / TypeScript foundation | Implemented |
| Fastify API foundation | Implemented |
| Prisma schema | Validated |
| PostgreSQL database creation | Completed locally |
| Redis / BullMQ configuration | Established |
| Authorization middleware | Implemented; integration work ongoing |
| Action validation | Implemented |
| Action orchestration | Implemented |
| Priority engine | Implemented |
| Recommendation engine | Implemented |
| Lifecycle management | Added |
| Audit architecture | Implemented; persistence integration ongoing |
| Event processing | Under development |
| Idempotency ledger schema | Added; migration pending |
| Database authentication | Pending verification |
| Full integration testing | Pending |
| Production deployment | Not established |

These statuses describe the development work and do not imply that all components have been verified in a live environment.

## 9. Development Roadmap

### Phase 1 — Core Foundation

- Establish project structure.
- Configure TypeScript and Node.js.
- Establish API runtime.
- Configure database architecture.
- Establish queue infrastructure.

### Phase 2 — Action Intelligence

- Implement action validation.
- Implement action orchestration.
- Establish priority calculations.
- Implement recommendation generation.
- Define lifecycle transitions.

### Phase 3 — Accountability and Persistence

- Complete database authentication.
- Apply Prisma migrations.
- Implement durable action persistence.
- Integrate audit persistence.
- Implement atomic event processing.
- Verify duplicate-event protection.

### Phase 4 — Security and Integration

- Verify authentication.
- Test role-based authorization.
- Validate webhook signatures.
- Implement external integration safeguards.
- Test operational error handling.

### Phase 5 — Testing and Reliability

- Complete unit tests.
- Complete integration tests.
- Test concurrent event processing.
- Verify lifecycle authorization.
- Validate database consistency.
- Test API and background worker operation.

### Phase 6 — Deployment Readiness

- Establish deployment configuration.
- Configure production secrets.
- Establish monitoring and logging.
- Complete security review.
- Conduct operational acceptance testing.
- Document deployment and recovery procedures.

## 10. Installation and Development

### Requirements

- Node.js compatible with the project engine requirement.
- npm.
- PostgreSQL.
- Redis.

### Install dependencies

```bash
npm ci
```

### Configure environment

Create or update `.env` using the project's environment template and your own local credentials.

Required configuration includes:

- `DATABASE_URL`
- `REDIS_URL`
- `NODE_ENV`
- `PORT`
- `HOST`

Keep credentials and secrets private. Never commit `.env` files or production secrets.

### Generate Prisma client

```bash
npx prisma generate
```

### Validate Prisma schema

```bash
npx prisma validate
```

### Check migration status

```bash
npx prisma migrate status
```

Do not run database reset commands against an environment containing data that must be preserved.

### Run development checks

```bash
npx tsc --noEmit
```

Run the project's configured tests and build scripts before considering a release.

## 11. Security and Data Protection

Development should follow these requirements:

- Store credentials in protected environment variables.
- Validate external input.
- Authenticate protected API operations.
- Enforce role-based authorization.
- Verify webhook signatures.
- Use idempotency keys for event processing.
- Avoid unnecessary resident-identifying data.
- Protect audit records against unauthorized modification.
- Review dependencies and security vulnerabilities.
- Maintain appropriate backup and recovery procedures.

Any handling of protected or confidential resident information requires appropriate legal, privacy, and security review before deployment.

## 12. Governance and Human Authority

BEAST 3.0 is designed to support accountable service administration.

Automated processing may organize information, identify deadlines, calculate priorities, and prepare recommendations.

Final decisions requiring government or agency authority must remain with properly authorized human decision-makers.

The platform is intended to support responsible administration rather than eliminate human accountability.

## 13. Long-Term Vision

The long-term objective is to establish an integrated resident-services infrastructure that can support:

- Benefits coordination.
- Family stability.
- Resident action management.
- Deadline protection.
- Service referrals.
- Administrative transparency.
- Interagency coordination.
- Performance measurement.
- Accountable public-service operations.

The FSSA engine is one component of the broader BEAST 3.0 architecture.

## 14. Project Stewardship

**New World Order Health And WellBeing Ministries DAO, LLC**

Project development and architectural stewardship.

GitHub organization and developer resources:

https://github.com/Pat333-ux

---

**Project Status:** Active Development

**Version:** BEAST 3.0

**Repository:** `fssa-auto-apply`

**Mission:** Building a higher standard of resident-centered service coordination, accountability, and wellbeing.
