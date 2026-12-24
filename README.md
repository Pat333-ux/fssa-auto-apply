# FSSA Auto Apply — BEAST 3.0

## Civic Governance & Public Benefits Administration Engine

**Indiana Public Benefits Intake, Case Management,
Resident Action Intelligence and Service Coordination**

---

| Project Information | Description |
|---|---|
| Repository | Pat333-ux/fssa-auto-apply |
| Platform | BEAST System 3.0 |
| Organization | New World Order Health and Wellbeing Ministries DAO, LLC |
| Runtime | Node.js / TypeScript |
| Current Documentation | Phase 7 Extended |
| Next Development Target | Phase 8 |
| Architecture | Modular Service-Oriented Architecture |
| Deployment Target | Containerized Cloud Runtime |
| Project Status | Independent Development |

---

## 1. Executive Overview

FSSA Auto Apply is an independent software development
project within the BEAST System 3.0 ecosystem.

The engine is designed to support resident-centered
public-benefits coordination, administrative
accountability, application lifecycle management,
deadline intelligence and reliable processing of
resident service events.

The long-term objective is to establish a modular
coordination infrastructure capable of supporting
individuals and families throughout the public-benefits
lifecycle while promoting:

- Administrative transparency
- Resident dignity
- Service continuity
- Data minimization
- Accountability
- Reliable event processing
- Human-centered decision support
- Interoperable service coordination
- Responsible automation
- Family stability and wellbeing

This project is intended to demonstrate and develop
alternative administrative software architecture.

### Independent System Notice

This repository:

- Is not an official Indiana FSSA system.
- Is not affiliated with or endorsed by Indiana FSSA.
- Does not possess government approval or delegated
  eligibility determination authority.
- Is not HIPAA-certified.
- Must not submit applications to government agencies
  without appropriate authorization and integration.
- Must not represent automated recommendations as
  official benefit determinations.

---

## 2. Mission

The mission of this engine is to reduce preventable
administrative barriers by providing residents and
authorized service personnel with reliable tools for:

- Organizing benefit applications.
- Understanding outstanding obligations.
- Monitoring important deadlines.
- Recording consent and authorization.
- Coordinating supporting documentation.
- Tracking application progress.
- Identifying potential administrative risks.
- Supporting timely human intervention.
- Maintaining accountable processing records.

The platform prioritizes prevention over avoidable
administrative disruption.

---

## 3. Programs Within Intended Scope

The architecture is intended to support coordination
workflows involving:

| Program | Coordination Scope |
|---|---|
| SNAP | Application and recertification tracking |
| Medicaid | Coverage coordination and renewals |
| TANF | Application and obligation tracking |
| CCDF | Childcare assistance coordination |
| LIHEAP | Energy assistance coordination |

Program inclusion does not establish official
integration, eligibility approval or agency authority.

Program-specific rules must be independently validated
before operational deployment.

---

## 4. Core Architectural Principles

### 4.1 Resident-Centered Administration

Residents should be able to understand:

- What information is being requested.
- Why information is required.
- What actions remain outstanding.
- Which deadlines are approaching.
- What recommendations have been generated.
- When human assistance may be appropriate.

### 4.2 Dignity and Fair Treatment

The system should be designed to:

- Minimize unnecessary administrative burden.
- Avoid stigmatizing classifications.
- Support accessible communication.
- Preserve meaningful opportunities for review.
- Avoid punitive automated decision-making.
- Record the rationale behind significant actions.

### 4.3 Prevention-Oriented Service Design

Administrative risks should be identified early enough
to support appropriate intervention.

Examples include:

- Approaching redetermination deadlines.
- Missing supporting documentation.
- Unresolved application obligations.
- Incomplete consent records.
- Duplicate processing attempts.
- Interrupted service workflows.

These indicators are intended for coordination and
human review rather than automatic adverse action.

### 4.4 Accountability by Design

Significant processing operations should support:

- Traceable event identifiers.
- Processing records.
- Controlled access.
- Reproducible validation.
- Explicit authorization boundaries.
- Error investigation.
- Operational monitoring.

---

## 5. Phase 7 Runtime Capabilities

The Phase 7 repository reference describes the
following runtime capabilities.

### 5.1 Intake and Case Management

The application architecture supports coordination
concepts involving:

- Resident applications.
- Consent records.
- Agency notices.
- Administrative obligations.
- Program coordination.
- Application lifecycle information.

### 5.2 Deadline Intelligence

The background worker architecture uses BullMQ and
Redis for deadline-oriented processing.

Documented workflow concepts include:

- Overdue obligation scanning.
- Approaching deadline identification.
- 72-hour reminder processing.
- Redetermination monitoring.
- Outbox event processing.

### 5.3 Resident Action Intelligence

The action intelligence architecture is intended to
support:

- Priority evaluation.
- Resident action recommendations.
- Lifecycle transitions.
- Processing records.
- Administrative risk identification.

Recommendations must remain distinguishable from
official eligibility determinations.

### 5.4 Authentication and Ownership Controls

The repository documents JOSE-based authentication
and resident ownership middleware.

These controls are intended to provide:

- Authenticated request processing.
- Resident resource ownership enforcement.
- Authorization boundaries.
- Protection against unauthorized resource access.

Authentication configuration and ownership behavior
must be verified through automated testing before
production use.

### 5.5 Outbox Idempotency

Phase 7 introduces processed outbox event tracking
through Prisma and PostgreSQL.

The objective is to prevent duplicate event
processing when workers retry or encounter
delivery failures.

Expected processing principles include:

- Stable event identifiers.
- Unique processing constraints.
- Retry-safe behavior.
- Durable processing records.
- Duplicate detection.

---

## 6. Technology Architecture

| Component | Technology |
|---|---|
| Runtime | Node.js |
| Language | TypeScript |
| Module System | ESM / NodeNext |
| API Framework | Fastify |
| Request Validation | Zod |
| Authentication | JOSE |
| Database | PostgreSQL |
| ORM | Prisma |
| Background Processing | BullMQ |
| Queue Infrastructure | Redis |
| Testing | Vitest |
| Containerization | Docker |
| Cloud Target | Google Cloud Run |
| Continuous Integration | GitHub Actions |

Actual versions and commands are defined by the
repository configuration.

---

## 7. High-Level System Architecture

```text
                 RESIDENT / AUTHORIZED USER
                            |
                            v
                    API ENTRY POINT
                         Fastify
                            |
                            v
                AUTHENTICATION CONTROLS
                          JOSE
                            |
                            v
                  OWNERSHIP ENFORCEMENT
                            |
                            v
                  VALIDATED API ROUTES
                           Zod
                            |
                            v
                  APPLICATION SERVICES
                            |
             +--------------+--------------+
             |              |              |
             v              v              v
       CASE RECORDS   ACTION LOGIC   OBLIGATIONS
             |              |              |
             +--------------+--------------+
                            |
                            v
                    POSTGRESQL / PRISMA
                            |
                            v
                       EVENT OUTBOX
                            |
                            v
                      REDIS / BULLMQ
                            |
                            v
                     BACKGROUND WORKER
                            |
                            v
                  PROCESSING EVENT RECORD
                            |
                            v
                  DUPLICATE EVENT CONTROL
```

This diagram represents the intended logical
architecture and should be verified against the
current implementation before deployment.

---

## 8. Benefits Administration Lifecycle

The following lifecycle describes the intended
administrative workflow.

```text
Resident Intake
      |
      v
Application Registration
      |
      v
Consent Verification
      |
      v
Documentation Coordination
      |
      v
Application Submission Preparation
      |
      v
Authorized Submission
      |
      v
Application Status Monitoring
      |
      v
Outstanding Obligation Management
      |
      v
Deadline Monitoring
      |
      v
Redetermination Coordination
      |
      v
Case Closure or Continued Assistance
```

Submission and official determination stages require
appropriate external authorization and are not
represented as existing government integrations.

---

## 9. Resident Action Intelligence

Resident Action Intelligence is intended to function
as an administrative decision-support layer.

### Intended evaluation categories

| Priority | Intended Meaning |
|---|---|
| Critical | Immediate human attention may be appropriate |
| High | Important unresolved administrative obligation |
| Medium | Action recommended within a reasonable period |
| Low | Routine follow-up |
| Informational | No immediate action identified |

### Potential evaluation inputs

- Obligation status.
- Deadline proximity.
- Missing documentation.
- Application status.
- Redetermination requirements.
- Unresolved notices.
- Processing failures.
- Resident consent status.

### Intended outputs

- Explainable recommendations.
- Suggested next actions.
- Administrative priority indicators.
- Human-review referrals.
- Processing history.
- Deadline notifications.

### Automated Decision Boundary

Resident Action Intelligence must not independently:

- Approve government benefits.
- Deny government benefits.
- Terminate government benefits.
- Issue official government determinations.
- Impose sanctions.
- Replace legally required human review.

---

## 10. Reliability and Event Processing

Reliable event processing is an important architectural
objective of the engine.

### 10.1 Outbox Pattern

The transactional outbox pattern is intended to
coordinate persistent application changes with
asynchronous processing events.

```text
Application Transaction
          |
          v
     Database Commit
          |
          v
       Outbox Event
          |
          v
      Worker Processing
          |
          v
  Processing Record Created
```

### 10.2 Idempotency

Idempotent processing helps ensure that repeated
delivery of the same event does not create duplicate
business effects.

Phase 7 documents:

- Processed outbox event persistence.
- Unique event processing controls.
- Idempotency integration testing.
- Retry-oriented event handling.

### 10.3 Intended Reliability Improvements

Future implementation should include:

- Dead-letter handling.
- Controlled retry policies.
- Exponential backoff.
- Failed-event investigation.
- Processing latency monitoring.
- Event reconciliation.
- Queue health reporting.
- Recovery procedures.

These items are development objectives unless
separately verified as implemented.

---

## 11. Security Architecture

The engine is intended to operate under a
least-privilege security model.

### Current documented security components

- JOSE authentication.
- Resident ownership middleware.
- Request validation.
- Resident resource access controls.

### Required production security objectives

- Role-based access control.
- Strict resource ownership verification.
- Encryption in transit.
- Encryption at rest.
- Secret rotation.
- Sensitive-data redaction.
- Audit event protection.
- Dependency vulnerability management.
- Session expiration.
- Incident response procedures.
- Secure backup and recovery.
- Administrative access review.

### Prohibited repository content

The repository must not contain:

- Production credentials.
- Private cryptographic keys.
- Real resident benefit records.
- Social Security numbers.
- Unredacted medical information.
- Real government account credentials.
- Production database connection secrets.

Use synthetic or properly de-identified data for
development and testing.

---

## 12. Privacy and Data Governance

The engine should follow privacy-by-design principles.

### 12.1 Data Minimization

Only collect information reasonably necessary for
an authorized coordination purpose.

### 12.2 Purpose Limitation

Information collected for service coordination should
not be repurposed without an appropriate lawful basis
and authorization.

### 12.3 Consent Management

The intended consent architecture should support:

- Consent creation.
- Purpose identification.
- Consent expiration.
- Consent revocation.
- Authorization history.
- Access scope restrictions.

### 12.4 Resident Access

Future resident-facing workflows should support:

- Access to authorized personal records.
- Correction requests.
- Consent review.
- Explanation of recommendations.
- Human assistance requests.
- Privacy-related inquiries.

### 12.5 Compliance Notice

Use of privacy-oriented technical controls does not
establish legal compliance or certification.

Applicable legal requirements must be assessed before
handling protected or regulated information.

---

## 13. Intended Role Architecture

The following roles represent a proposed future
authorization model.

| Role | Intended Access |
|---|---|
| Resident | Authorized personal records |
| Support Worker | Explicitly authorized resident coordination |
| Case Coordinator | Assigned case workflows |
| Agency Worker | Authorized agency integration workflows |
| Agency Administrator | Agency-level administrative controls |
| Auditor | Approved accountability records |
| Platform Administrator | Restricted infrastructure administration |

All roles require explicit permission definitions,
ownership boundaries and automated authorization tests.

No external agency role is authorized merely by
appearing in this documentation.

---

## 14. Repository Structure

The following structure reflects the Phase 7
documentation and selected repository artifacts.

```text
fssa-auto-apply/
├── .github/
│   └── workflows/
│       └── phase7-verify.yml
├── docs/
├── prisma/
│   └── migrations/
│       └── 20261222000000_add_processed_outbox_events/
├── scripts/
│   └── smoke-check.ts
├── src/
│   ├── middleware/
│   │   └── auth.ts
│   ├── routes/
│   │   └── action-intelligence.ts
│   ├── services/
│   │   └── action-event-processor.ts
│   ├── app.ts
│   └── worker.ts
├── tests/
│   └── action-intelligence.integration.test.ts
├── .dockerignore
├── .gitignore
├── DEPLOYMENT.md
├── Dockerfile
├── docker-compose.test.yml
├── env.example
├── package-lock.json
├── package.json
├── README.md
└── tsconfig.json
```

Consult the actual repository for the complete and
current directory structure.

---

## 15. Local Development

### 15.1 Prerequisites

The development environment requires compatible
versions of:

- Node.js
- npm
- PostgreSQL
- Redis
- Git

Docker may be used for the supported local test
infrastructure.

Refer to `package.json` and `DEPLOYMENT.md` for
repository-specific requirements.

### 15.2 Clone Repository

```bash
git clone https://github.com/Pat333-ux/fssa-auto-apply.git
cd fssa-auto-apply
```

### 15.3 Install Dependencies

```bash
npm ci
```

Use `npm ci` when the committed lockfile is available
and synchronized with `package.json`.

### 15.4 Configure Environment

```bash
cp env.example .env
```

Review the environment configuration before
starting any services.

Never use production credentials in a local
development environment.

### 15.5 Start Supported Test Infrastructure

If Docker is installed and the test configuration
is appropriate for the environment:

```bash
docker compose -f docker-compose.test.yml up -d
```

Review the compose configuration before use.

### 15.6 Prisma Setup

If Prisma Client generation and migration commands
are not exposed through package scripts, the
following standard Prisma commands may be applicable:

```bash
npx prisma generate
npx prisma migrate deploy
```

Verify the Prisma schema and database connection
before applying migrations.

### 15.7 Verify Available Commands

Inspect the repository scripts before selecting
development, build or test commands:

```bash
npm run
```

Run the relevant commands defined by the project
for:

- TypeScript verification.
- Automated testing.
- API startup.
- Worker startup.
- Production compilation.
- Smoke testing.

Do not assume a script exists without checking
`package.json`.

---

## 16. Testing and Verification

### 16.1 Phase 7 Verification

The repository includes a GitHub Actions workflow
intended to verify runtime integration using
PostgreSQL and Redis.

Documented verification areas include:

- Database-backed integration testing.
- Queue infrastructure verification.
- Authentication behavior.
- Resident ownership enforcement.
- Action intelligence integration.
- Outbox event idempotency.

### 16.2 API Health Verification

The repository includes a smoke-check script
associated with health and API verification.

Health checks should distinguish between:

- Process availability.
- Application readiness.
- Database connectivity.
- Redis connectivity.
- Worker readiness.
- Dependency availability.

### 16.3 Future Testing Objectives

- Unit testing.
- Contract testing.
- Authorization boundary testing.
- Negative authentication testing.
- Duplicate-event testing.
- Retry recovery testing.
- Privacy regression testing.
- Performance testing.
- Accessibility testing.
- Disaster recovery testing.

A committed test or workflow is not evidence of a
passing execution. Review the latest GitHub Actions
results for verified status.

---

## 17. Operational Observability

A production-ready system requires visibility into
runtime health and administrative processing.

### Proposed operational indicators

| Indicator | Purpose |
|---|---|
| API Availability | Monitor service availability |
| Request Latency | Measure response performance |
| Worker Health | Monitor background processing |
| Queue Depth | Identify processing backlogs |
| Event Failures | Detect unsuccessful processing |
| Duplicate Events | Verify idempotency effectiveness |
| Deadline Processing | Monitor reminder execution |
| Authorization Failures | Detect access-control issues |
| Database Health | Monitor persistent storage |
| Redis Health | Monitor queue infrastructure |

### Future observability requirements

- Structured logging.
- Correlation identifiers.
- Error classification.
- Metrics collection.
- Alert thresholds.
- Operational dashboards.
- Audit review procedures.
- Privacy-aware log retention.

Operational metrics must avoid exposing sensitive
resident information.

---

## 18. BEAST 3.0 Ecosystem Integration

FSSA Auto Apply is intended to operate as a
specialized service engine within a larger modular
ecosystem.

### Intended integration relationships

| BEAST Component | Intended Responsibility |
|---|---|
| Unified Resident Services Engine | Resident service coordination |
| Public Benefits Modernization Engine | Benefits workflow modernization |
| Family Stability and Prevention Engine | Preventive family support |
| Performance and Accountability Engine | Operational accountability |
| Integration Gateway | Controlled external communication |
| Unified Government Operations Core | Cross-service orchestration |
| People-Centered Digital Government | Role and resident interaction architecture |
| Executive Administration | Internal governance coordination |

These relationships are architectural objectives.
They do not establish that the repositories are
currently connected, deployed or operational together.

### Intended integration flow

```text
BEAST Resident Services
           |
           v
FSSA Auto Apply Engine
           |
           v
Benefits Coordination Events
           |
           v
Integration Gateway
           |
           v
Authorized BEAST Services
```

All cross-service communication should require:

- Explicit authentication.
- Contract validation.
- Authorization.
- Data minimization.
- Error handling.
- Traceable event identifiers.
- Versioned integration interfaces.

---

## 19. Phase 8 Development Roadmap

### Phase 8 — Resident Protection and
### Administrative Resilience

The next development phase should focus on
strengthening reliability, transparency and resident
protection before expanding external integrations.

#### 8.1 Consent Lifecycle Service

Implement:

- Consent issuance.
- Consent verification.
- Purpose restrictions.
- Expiration handling.
- Revocation processing.
- Consent audit records.

#### 8.2 Resident Rights Service

Implement:

- Resident rights requests.
- Correction workflows.
- Human-review requests.
- Administrative explanation requests.
- Rights-related processing records.

#### 8.3 Administrative Appeal Coordination

Implement:

- Appeal request registration.
- Supporting document references.
- Deadline tracking.
- Human-review assignment.
- Appeal status history.

The service should coordinate appeals without
representing itself as an official appeals authority.

#### 8.4 Explainable Action Intelligence

Implement:

- Recommendation rationale.
- Rule version identification.
- Evaluation timestamps.
- Supporting obligation references.
- Human-readable explanations.
- Human override records.

#### 8.5 Dead-Letter and Recovery Service

Implement:

- Failed-event classification.
- Retry exhaustion handling.
- Dead-letter queue integration.
- Recovery authorization.
- Replay tracking.
- Operational investigation records.

#### 8.6 Resident Notification Preferences

Implement:

- Communication preferences.
- Language preferences.
- Accessibility preferences.
- Notification authorization.
- Delivery status records.

#### 8.7 Service Continuity Risk Indicators

Implement administrative indicators for:

- Approaching deadlines.
- Unresolved notices.
- Missing documents.
- Interrupted workflows.
- Potential renewal delays.

Indicators must avoid stigmatizing classifications
and unsupported eligibility predictions.

#### 8.8 Operational Accountability

Implement:

- Correlation identifiers.
- Processing metrics.
- Audit event consistency.
- Service health reporting.
- Administrative exception reporting.

#### 8.9 Integration Contract Layer

Implement:

- Versioned event contracts.
- Shared validation schemas.
- Contract compatibility testing.
- Integration authentication.
- Event origin verification.

#### 8.10 Production Readiness Verification

Complete:

- End-to-end verification.
- Dependency review.
- Authorization testing.
- Migration testing.
- Worker recovery testing.
- Privacy review.
- Deployment verification.
- Operational recovery documentation.

---

## 20. Future Development Phases

| Phase | Development Objective |
|---|---|
| Phase 7 | Runtime, authentication and event reliability |
| Phase 8 | Resident protection and administrative resilience |
| Phase 9 | Interoperability and integration contracts |
| Phase 10 | Operational observability and resilience |
| Phase 11 | Accessibility and resident experience |
| Phase 12 | Controlled pilot readiness |
| Phase 13 | Authorized external integration evaluation |

Phase 7 describes the current documented development
baseline.

Phases 8 through 13 are proposed roadmap targets,
not completion claims or guaranteed schedules.

---

## 21. Production Readiness Criteria

The engine should not be represented as production-ready
until appropriate verification has been completed.

### Minimum proposed acceptance criteria

- Authentication tests pass.
- Ownership enforcement tests pass.
- Authorization boundary tests pass.
- Database migrations execute successfully.
- Duplicate event tests pass.
- Worker retry behavior is verified.
- Queue recovery behavior is verified.
- API and worker health checks succeed.
- Secrets are managed securely.
- Sensitive data is excluded from logs.
- Dependency vulnerabilities are reviewed.
- Privacy obligations are assessed.
- Backup restoration is tested.
- Deployment rollback procedures exist.
- Human-review safeguards are documented.
- Accessibility requirements are evaluated.
- External integrations have explicit authorization.

Production readiness must be supported by actual
test results, deployment evidence and operational
review rather than documentation alone.

---

## 22. Deployment Architecture

The intended containerized deployment model separates
API processing from background worker processing.

```text
                  CLOUD RUNTIME
                        |
            +-----------+-----------+
            |                       |
            v                       v
        API SERVICE             WORKER SERVICE
            |                       |
            +-----------+-----------+
                        |
             +----------+----------+
             |                     |
             v                     v
         POSTGRESQL               REDIS
```

The deployment architecture should support:

- Independent service configuration.
- Secure environment variables.
- Health monitoring.
- Controlled scaling.
- Database connection limits.
- Worker concurrency limits.
- Graceful shutdown.
- Deployment rollback.
- Operational alerting.

Refer to `DEPLOYMENT.md` for repository-specific
deployment procedures.

---

## 23. Governance and Responsible Automation

Automation within this engine should remain bounded
by explicit authority and accountability controls.

### Governance principles

1. No unauthorized government representation.
2. No automated adverse benefit determinations.
3. No undisclosed external submission.
4. No access without appropriate authorization.
5. No processing beyond the intended purpose.
6. No concealment of processing failures.
7. No unnecessary exposure of resident information.
8. Meaningful human review for significant actions.
9. Traceable administrative processing.
10. Clear distinction between implemented and
    proposed capabilities.

BEAST governance mechanisms do not override
applicable law, government authority, contractual
obligations or resident privacy requirements.

---

## 24. Operational Status Reporting

Development status should be reported using
verifiable evidence.

Recommended categories include:

| Status | Meaning |
|---|---|
| Proposed | Documented future capability |
| In Development | Implementation underway |
| Implemented | Code exists in the repository |
| Tested | Relevant automated tests pass |
| Integrated | Verified connection to another service |
| Deployed | Running in an identified environment |
| Authorized | Appropriate external authority established |
| Production Ready | Required acceptance criteria satisfied |

These categories must not be treated as interchangeable.

---

## 25. Known Verification Requirements

The following should be reviewed during continued
development:

- Latest GitHub Actions results.
- Dependency vulnerability reports.
- Prisma Client generation.
- Migration compatibility.
- Environment configuration.
- API startup behavior.
- Worker startup behavior.
- PostgreSQL connectivity.
- Redis connectivity.
- Authentication configuration.
- Authorization test coverage.
- Outbox processing behavior.
- Cloud deployment configuration.

This documentation does not independently certify
the current status of these components.

---

## 26. Public-Service Vision

The long-term vision of the FSSA Auto Apply engine
is to demonstrate how responsible digital
infrastructure can support public-service
coordination through:

- Earlier identification of administrative barriers.
- More understandable resident workflows.
- Reliable deadline management.
- Coordinated assistance.
- Transparent administrative records.
- Prevention-oriented service design.
- Responsible automation.
- Meaningful human intervention.
- Privacy-conscious information management.
- Measurable operational accountability.

The objective is to improve the design and
coordination of administrative services while
preserving lawful authority, individual dignity
and resident rights.

---

## 27. Project Governance

**Organization:**

New World Order Health and Wellbeing Ministries
DAO, LLC

**Platform:**

BEAST System 3.0

**Repository:**

https://github.com/Pat333-ux/fssa-auto-apply

**Project Classification:**

Independent civic technology and public-benefits
administration software development.

---

## 28. License

Refer to the repository license configuration.

Unless otherwise established by the applicable
license and authorization, repository publication
does not grant permission to access external
government systems, resident records or restricted
agency infrastructure.

---

## 29. Development Status Notice

This README is a Phase 7 extended documentation
baseline with a proposed Phase 8 roadmap.

The repository's actual implementation status must
be determined through:

- Source code inspection.
- Automated test results.
- Continuous integration results.
- Runtime verification.
- Integration evidence.
- Deployment records.
- Appropriate authorization records.

Documentation is intended to describe the architecture,
development direction and responsible operational
boundaries of the project.

---

**BEAST System 3.0**

*Building accountable, resident-centered and
prevention-oriented digital service infrastructure.*
