
# BEAST 3.0 — FSSA Civic Governance & Benefits Administration Engine

**Repository:** `fssa-auto-apply`  
**Organization:** New World Order Health and WellBeing Ministries DAO, LLC  
**Platform:** BEAST 3.0  
**Development milestone:** Phase 8 — Resident Protection & Administrative Resilience  
**Status:** Active development — integration and validation required

---

## 1. Project mission

The BEAST 3.0 FSSA Civic Governance & Benefits Administration Engine is a modular public-benefits modernization project designed to support more accessible, accountable, transparent, and coordinated resident services.

The project focuses on improving how resident-service workflows are organized, validated, tracked, explained, and recovered when administrative or technical failures occur.

Its long-term objective is to establish a people-centered service coordination architecture that can support:

- Resident service navigation.
- Public-benefit application workflows.
- Administrative coordination.
- Resident rights and procedural protections.
- Family stability and prevention.
- Agency interoperability.
- Operational accountability.
- Secure digital government services.

BEAST 3.0 is an independent development project. It is not an official Indiana FSSA system and does not represent an agency-approved replacement for existing government programs.

## 2. Development progress

The repository has progressed through eight planned development phases.

| Phase | Development area |
|---|---|
| Phase 1 | Foundational project architecture |
| Phase 2 | Core application infrastructure |
| Phase 3 | Resident and benefits workflow foundations |
| Phase 4 | API and service architecture |
| Phase 5 | Integration and operational foundations |
| Phase 6 | Fastify API runtime |
| Phase 7 | Runtime, authentication, resident ownership, and outbox foundations |
| Phase 8 | Resident protection and administrative resilience |

Phase 8 adds a structured resident-protection layer covering consent, rights notices, appeals, explanations, continuity risk, notifications, audit correlation, resident events, and failed-job recovery.

**Development status:** Planned Phase 8 source and documentation files have been authored. Integration, compilation, automated test execution, and production readiness remain subject to verification.

## 3. Core capabilities

### 3.1 Resident service coordination

The engine is designed to support organized resident workflows, including:

- Resident intake.
- Application tracking.
- Case-related workflow coordination.
- Administrative status visibility.
- Service referrals.
- Resident communication.
- Cross-service coordination.

### 3.2 Public-benefit workflow modernization

The architecture provides a foundation for:

- Structured application processing.
- Validation of submitted information.
- Workflow tracking.
- Administrative task coordination.
- Integration with authorized external services.
- Auditable processing records.

Automated workflow assistance must not be represented as an official eligibility determination.

### 3.3 Resident protection

Phase 8 introduces:

- Consent lifecycle management.
- Rights notice records.
- Acknowledgment tracking.
- Appeal coordination.
- Resident-facing action explanations.
- Notification preference management.
- Resident-scoped event contracts.

These capabilities are intended to make administrative processes more understandable and accountable.

### 3.4 Administrative resilience

The system includes planned foundations for:

- Continuity risk assessment.
- Failed-job quarantine.
- Controlled retries.
- Idempotent processing.
- Audit event correlation.
- Standardized resident workflow events.
- Operational recovery.

### 3.5 Accountability and auditability

The architecture emphasizes:

- Explicit event identifiers.
- Resident and case scoping.
- Correlation identifiers.
- Controlled access to sensitive audit details.
- Append-only audit interfaces.
- Traceable administrative operations.

## 4. Phase 8 architecture

### Resident protection components

| Component | Source file |
|---|---|
| Consent contract | `src/contracts/consent.ts` |
| Consent lifecycle | `src/services/consent-lifecycle.ts` |
| Resident rights contract | `src/contracts/resident-rights.ts` |
| Resident rights service | `src/services/resident-rights.ts` |
| Appeal contract | `src/contracts/appeal.ts` |
| Appeal coordination | `src/services/appeal-coordination.ts` |
| Action explanations | `src/services/action-explainer.ts` |
| Continuity risk | `src/services/continuity-risk.ts` |
| Dead-letter recovery | `src/services/dead-letter-manager.ts` |
| Notification preferences | `src/contracts/notification-preferences.ts` |
| Notification service | `src/services/notification-preferences.ts` |
| Audit correlation | `src/services/audit-correlator.ts` |
| Resident events | `src/contracts/resident-events.ts` |

### Phase 8 documentation

- `docs/phase8-architecture.md`
- `docs/phase8-readiness.md`

These documents establish the architecture, security boundaries, implementation checklist, and release gates.

## 5. Technical architecture

The repository's documented technology foundation includes:

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Language | TypeScript |
| API | Fastify |
| Database | PostgreSQL |
| ORM | Prisma |
| Queue processing | BullMQ |
| Queue infrastructure | Redis |
| Authentication | JOSE-based authentication |
| Testing | Repository-configured automated tests |
| Deployment artifacts | Cloud Run configuration |

The intended architectural separation is:

1. API routes receive and validate requests.
2. Authentication establishes actor identity.
3. Authorization enforces resident and agency scope.
4. Domain services apply business rules.
5. Repository adapters persist changes.
6. Audit and outbox mechanisms record consequential activity.
7. Workers process authorized asynchronous tasks.

Actual implementation and deployment configuration must be verified against the repository before relying on any individual capability.

## 6. Resident-centered operating principles

BEAST 3.0 is designed around the following principles:

**Dignity:** Residents should be treated as people with rights and needs, not merely as administrative records.

**Transparency:** Administrative actions should be understandable.

**Accessibility:** Digital services should not become the only practical path to assistance.

**Accountability:** Important administrative actions should be traceable.

**Privacy:** Resident information should be protected through scoped authorization and data minimization.

**Procedural fairness:** Residents should retain access to applicable review and appeal processes.

**Continuity:** Technical failures should not silently erase resident requests or prevent appropriate follow-up.

## 7. Security and governance

The project is being developed with an emphasis on:

- Role-based access controls.
- Resident ownership enforcement.
- Agency-scoped authorization.
- Secure authentication.
- Audit logging.
- Data minimization.
- Idempotent asynchronous processing.
- Controlled administrative privileges.
- Secure secret management.

Production deployment requires additional security review, privacy review, legal review, and verification of all access-control boundaries.

No feature should be treated as legally compliant solely because it has been implemented in software.

## 8. Development environment

### Prerequisites

Verify the versions required by the repository's `package.json` and deployment configuration.

The documented development stack includes:

- Node.js 22 or the repository's currently supported version.
- npm.
- PostgreSQL.
- Redis.
- Git.

### Clone the repository

```bash
git clone https://github.com/Pat333-ux/fssa-auto-apply.git

cd fssa-auto-apply
```

### Install dependencies

```bash
npm ci
```

### Configure environment

Use the repository's environment example and configuration documentation.

Do not commit production credentials, database passwords, signing keys, or API secrets.

### Generate Prisma client

If configured in the package scripts:

```bash
npm run prisma:generate
```

### Run database migrations

Use the repository's configured migration command after reviewing the migration files and confirming the target database.

### Validate the project

```bash
npm run typecheck
npm test
```

If a build script exists:

```bash
npm run build
```

## 9. Testing and quality assurance

The project should be validated through:

- TypeScript compilation.
- Automated unit tests.
- Integration tests.
- API authorization tests.
- Resident ownership tests.
- Database migration tests.
- Queue recovery tests.
- Audit persistence tests.
- Security testing.
- Accessibility testing.

A source file or test file being present does not establish that its behavior has passed validation.

## 10. Development roadmap

### Phase 8 — Resident Protection & Administrative Resilience

<text>Authored; validation and integration pending.</text>

Focus:

- Consent lifecycle.
- Resident rights.
- Appeal coordination.
- Action explanations.
- Continuity risk.
- Notification preferences.
- Dead-letter recovery.
- Audit correlation.
- Resident events.

### Phase 9 — Unified Resident Case Management & Service Coordination

Proposed next development milestone.

Planned objectives:

1. Establish a unified resident case record.
2. Connect resident events to case workflows.
3. Introduce service-plan coordination.
4. Track referrals and service-provider responses.
5. Establish case ownership and assignment rules.
6. Add interagency coordination boundaries.
7. Improve resident-facing case status visibility.
8. Establish service-level monitoring.
9. Connect case history to authorized audit timelines.
10. Introduce end-to-end workflow tests.

Phase 9 should build on the resident protections established in Phase 8.

## 11. Project structure

The following represents the documented architectural areas, not a guarantee that every directory is present in the current checkout.

```text
fssa-auto-apply/
├── docs/
│   ├── phase8-architecture.md
│   └── phase8-readiness.md
├── prisma/
├── src/
│   ├── contracts/
│   ├── routes/
│   ├── services/
│   ├── config/
│   ├── crypto/
│   ├── db/
│   ├── index.ts
│   └── worker.ts
├── tests/
├── package.json
└── README.md
```

## 12. Project governance and responsible use

BEAST 3.0 is intended to support resident wellbeing and responsible administrative modernization.

The project does not claim:

- Official ownership or endorsement by Indiana FSSA.
- Authority to make government eligibility determinations.
- Automatic approval of benefits.
- Replacement of statutory administrative procedures.
- Completed security or legal certification.
- Production readiness without validation.

Government integrations must be authorized by the relevant agencies and governed by applicable law, privacy requirements, and agreements.

## 13. Project objective

The long-term goal is to develop an integrated, modular, resident-centered government services architecture capable of coordinating information and administrative workflows across authorized service providers.

The system should help make public-service processes:

- More understandable.
- More accountable.
- More accessible.
- More resilient.
- More coordinated.
- More respectful of resident dignity.

**BEAST 3.0 — Building a Higher Standard of Wellbeing for Indiana Residents.**

---

**Maintained by:** New World Order Health and WellBeing Ministries DAO, LLC  
**Repository:** https://github.com/Pat333-ux/fssa-auto-apply  
**Development status:** Active development
