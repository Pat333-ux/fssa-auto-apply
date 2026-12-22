# FSSA Auto Apply — BEAST 3.0

## Indiana Public Benefits Intake, Case Management, and Resident Action Intelligence

**Repository:** `Pat333-ux/fssa-auto-apply`  
**Platform:** BEAST System 3.0  
**Organization:** New World Order Health and WellBeing Ministries DAO, LLC  
**Runtime:** Node.js / TypeScript  
**License:** See repository configuration

---

## 1. Project Overview

`fssa-auto-apply` is a public-benefits intake and case-management runtime developed as part of the BEAST System 3.0 ecosystem.

The project is designed to modernize how public-benefit applications, consent records, agency notices, obligations, deadlines, and resident actions are coordinated.

Its objective is to establish a structured, auditable, and extensible software foundation for benefits administration and resident service coordination.

The system is designed to support programs including:

- Supplemental Nutrition Assistance Program (SNAP)
- Medicaid
- Temporary Assistance for Needy Families (TANF)
- Child Care and Development Fund (CCDF)
- Low Income Home Energy Assistance Program (LIHEAP)

The platform is intended to improve the coordination of application information, administrative obligations, time-sensitive events, and resident-facing actions.

**Important:** This repository is an independent software development project. It is not an official Indiana FSSA system and does not establish government approval, agency authorization, or eligibility determination authority.

---

## 2. Core System Capabilities

### Benefits Intake and Case Management

The runtime provides a foundation for:

- Benefits application intake.
- Application case management.
- Resident consent records.
- Agency notice processing.
- Administrative obligation tracking.
- Program-specific case coordination.

### Deadline Intelligence

The background processing system uses BullMQ and Redis to scan for important case events.

Current scanner capabilities include:

- Overdue obligation detection.
- Upcoming deadline reminders.
- Redetermination reminders.
- Active consent checks.
- Idempotent event creation through the database outbox.

The current deadline scanner operates on a recurring five-minute schedule and identifies obligations approaching within a 72-hour reminder window.

### Resident Action Intelligence

The Resident Action Intelligence development track extends the platform toward structured resident assistance.

Its intended capabilities include:

- Identifying important case events.
- Prioritizing time-sensitive actions.
- Generating recommendations.
- Managing action lifecycles.
- Recording action transitions.
- Maintaining auditable processing records.

The Phase 4 and Phase 5 integration components have been supplied as development artifacts. Their compatibility with the existing runtime, database, and test suite remains subject to verification.

---

## 3. Technology Architecture

| Component | Technology |
|---|---|
| Runtime | Node.js |
| Language | TypeScript |
| API framework | Fastify 5 |
| Database | PostgreSQL |
| ORM | Prisma 6 |
| Background jobs | BullMQ |
| Queue infrastructure | Redis |
| Authentication library | JOSE |
| Validation | Zod |
| Testing | Vitest |
| Development runtime | TSX |

### Architectural Layers

**API Layer**

Handles HTTP requests, application endpoints, runtime configuration, and centralized error responses.

**Database Layer**

Uses Prisma to interact with PostgreSQL and maintain application and case-management records.

**Background Processing Layer**

Uses BullMQ and Redis to schedule and process deadline-related events.

**Intelligence Layer**

Contains the developing Resident Action Intelligence components for priority evaluation, recommendations, action validation, and lifecycle management.

**Security Layer**

Provides the foundation for authentication, authorization, resident ownership controls, and protected audit access.

**Observability Layer**

Provides the developing metrics and monitoring components required to evaluate processing activity and operational behavior.

---

## 4. Repository Structure

The repository includes the following principal areas:

```text
fssa-auto-apply/
│
├── .github/
│   └── workflows/
│
├── docs/
│
├── prisma/
│   └── migrations/
│
├── src/
│   ├── config/
│   ├── intelligence/
│   │   └── action-engine/
│   ├── middleware/
│   ├── observability/
│   ├── routes/
│   ├── schemas/
│   ├── services/
│   ├── app.ts
│   ├── config.ts
│   ├── crypto.ts
│   ├── db.ts
│   ├── index.ts
│   └── worker.ts
│
├── tests/
│
├── Dockerfile
├── docker-compose.test.yml
├── DEPLOYMENT.md
├── package.json
├── package-lock.json
└── tsconfig.json
```

This structure separates the API runtime, background processing, database infrastructure, security middleware, and action-intelligence development.

---

## 5. API Runtime

The Fastify application provides the foundation for HTTP-based application services.

Existing entry-point routes include:

| Endpoint | Purpose |
|---|---|
| `GET /` | Service information |
| `GET /health` | API liveness |
| `GET /api/v1` | API information |

The broader application runtime includes application, consent, agency-notice, and obligation route capabilities as described in the original project documentation.

Protected action-intelligence endpoints require completed route registration and security integration before they should be considered operational.

---

## 6. Background Processing

The current worker uses the queue:

`fssa-deadline-scanner`

Its recurring job is:

`scan-deadlines`

The worker identifies:

1. Overdue obligations.
2. Upcoming 72-hour deadlines.
3. Upcoming redetermination dates.

Events are written through the database outbox using deterministic idempotency keys.

This design provides a foundation for reliable event coordination and future integration with the Resident Action Intelligence engine.

---

## 7. Security and Privacy Objectives

The platform's development architecture incorporates security requirements including:

- Authentication of protected requests.
- Role-based access control.
- Resident ownership verification.
- Input validation.
- Controlled error responses.
- Sensitive-data-aware logging.
- Consent-aware agency coordination.
- Audit-event integrity.
- Duplicate-event prevention.

These are implementation objectives and components under development, not a certification of HIPAA compliance or authorization to access government records.

Production use involving protected or sensitive resident information requires appropriate legal authority, security controls, risk assessments, agreements, and independent validation.

---

## 8. BEAST 3.0 Ecosystem Integration

`fssa-auto-apply` is intended to operate as a specialized public-benefits processing component within BEAST System 3.0.

Its broader architectural purpose is to support coordination between:

- Resident intake.
- Household information.
- Benefits applications.
- Case-management processes.
- Agency notices.
- Administrative obligations.
- Resident action recommendations.
- Auditable governance workflows.

The long-term objective is to establish a modular service architecture capable of supporting coordinated resident services across multiple programs and participating organizations.

---

## 9. Development and Installation

### Requirements

- Node.js compatible with the selected dependencies.
- npm.
- PostgreSQL.
- Redis.

### Install Dependencies

```bash
npm ci
```

### Generate Prisma Client

```bash
npm run prisma:generate
```

### Build TypeScript

```bash
npm run build
```

### Run Tests

```bash
npm test
```

### Start Development API

```bash
npm run dev
```

### Start Development Worker

```bash
npm run dev:worker
```

Environment configuration and database setup must follow the instructions in `DEPLOYMENT.md`.

---

## 10. Deployment Architecture

The repository includes deployment and containerization resources.

The documented deployment foundation includes:

- PostgreSQL.
- Redis.
- Prisma migrations.
- Docker.
- Cloud Run deployment guidance.

Before deployment, operators must validate environment variables, database migrations, queue connectivity, authentication configuration, authorization policies, and operational monitoring.

A successful build alone does not establish production readiness.

---

## 11. Development Roadmap

The project is progressing through the following development priorities:

| Phase | Development objective |
|---|---|
| Core Runtime | Benefits intake and case-management foundation |
| Resident Action Intelligence | Priority, recommendations, and action lifecycle |
| Production Hardening | Persistence, authentication, authorization, and audit controls |
| End-to-End Integration | Runtime adapters, event processing, and observability |
| Integration Audit | Verify actual repository compatibility |
| Runtime Validation | Compile, test, and validate database and worker behavior |
| Production Readiness | Security review, operational testing, and deployment acceptance |

The current focus is repository integration auditing and runtime validation.

---

## 12. Project Mission

The mission of this project is to develop a more coordinated, transparent, and responsive approach to resident benefits administration.

By combining structured case management, deadline intelligence, resident action recommendations, and auditable processing, BEAST 3.0 seeks to establish a software foundation for improved public-service coordination.

The intended outcome is a system architecture that places resident needs, accountable administration, and reliable information coordination at the center of the service process.

---

## 13. Project Status

**Development status:** Active development.

The repository contains an established FSSA runtime foundation and additional Resident Action Intelligence development components.

The integration, compilation, security testing, and production acceptance of those components remain ongoing.

No claim of government adoption, official FSSA affiliation, HIPAA certification, or production readiness is made by this repository.

---

## 14. Documentation

- [Deployment Guide](DEPLOYMENT.md)
- [Repository Source](https://github.com/Pat333-ux/fssa-auto-apply)
- [Issues and Development Tracking](https://github.com/Pat333-ux/fssa-auto-apply/issues)

**BEAST System 3.0 — Building a higher standard of wellbeing through coordinated technology, accountable administration, and resident-centered services.**
