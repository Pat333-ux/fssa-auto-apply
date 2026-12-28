
# Phase 8 — Resident Protection & Administrative Resilience Architecture

**Project:** BEAST 3.0 FSSA Civic Governance & Benefits Administration Engine  
**Phase:** 8  
**Status:** Architecture specification  
**Version:** 1.0.0

---

## 1. Purpose

Phase 8 establishes a resident-protection and administrative-resilience layer for the BEAST 3.0 FSSA engine.

The phase is designed to strengthen:

- Resident consent and authorization.
- Resident rights and notice acknowledgment.
- Appeal coordination and procedural visibility.
- Plain-language explanations of administrative actions.
- Service continuity and operational risk monitoring.
- Notification preferences.
- Failed-job recovery.
- Cross-service audit correlation.
- Standardized resident workflow events.

The objective is to make administrative workflows more understandable, accountable, recoverable, and resident-centered.

**Important boundary:** These services support administrative processes. They do not independently determine legal eligibility, terminate benefits, replace agency decision-makers, or substitute for required human review.

## 2. Architectural principles

Phase 8 follows these principles:

1. Resident ownership: resident-specific information must be protected by verified ownership and authorization.
2. Purpose limitation: information is accessed only for an authorized purpose.
3. Least privilege: each actor receives only the permissions required for their role.
4. Explainability: residents should receive understandable explanations of administrative actions.
5. Procedural fairness: appeals and review opportunities must remain visible.
6. Auditability: significant operations must produce traceable records.
7. Resilience: recoverable failures must not silently become lost resident requests.
8. Human accountability: legally consequential decisions remain subject to authorized human and agency processes.
9. Accessibility: residents must have meaningful alternatives when digital communication fails.
10. Data minimization: sensitive information must not be copied into unnecessary logs or notifications.

## 3. Component architecture

### 3.1 Consent lifecycle

**Files:**
- `src/contracts/consent.ts`
- `src/services/consent-lifecycle.ts`

Responsibilities:

- Validate consent requests.
- Record consent scope and purpose.
- Track consent versions.
- Support revocation.
- Verify whether a requested operation has an applicable consent record.
- Produce auditable consent events.

Consent must not be inferred from silence, inactivity, or the mere use of a service.

Revocation must affect future processing according to the applicable legal and operational rules. It does not automatically erase records that must be retained under a lawful retention obligation.

### 3.2 Resident rights

**Files:**
- `src/contracts/resident-rights.ts`
- `src/services/resident-rights.ts`

Responsibilities:

- Record resident-facing rights notices.
- Track notice versions.
- Record delivery and acknowledgment information.
- Preserve the distinction between receiving a notice and agreeing with its contents.

Acknowledgment is not a waiver of rights, an admission, or consent to an adverse decision.

### 3.3 Appeal coordination

**Files:**
- `src/contracts/appeal.ts`
- `src/services/appeal-coordination.ts`

Responsibilities:

- Register appeals.
- Associate supporting evidence references.
- Track procedural status.
- Record review activity.
- Preserve deadlines and administrative history.

The appeal service coordinates information. It must not automatically reject an appeal merely because of a missing notification, failed integration, or unverified system signal.

### 3.4 Action explanations

**File:**
- `src/services/action-explainer.ts`

Responsibilities:

- Produce understandable explanations of administrative actions.
- Identify the source of an explanation.
- Present relevant next steps.
- Identify available review or appeal channels when supplied by an authoritative source.

An explanation is not itself a legal determination. The service must not invent a reason, policy citation, deadline, or appeal right.

### 3.5 Continuity risk

**File:**
- `src/services/continuity-risk.ts`

Responsibilities:

- Identify potential interruptions to resident services.
- Provide structured risk information.
- Support operational escalation.
- Help administrators prioritize continuity work.

Risk scores must not be treated as automatic eligibility decisions or as proof of resident misconduct.

### 3.6 Dead-letter management

**File:**
- `src/services/dead-letter-manager.ts`

Responsibilities:

- Quarantine failed jobs.
- Record failure context.
- Schedule controlled retries.
- Track retry attempts.
- Resolve or discard jobs through authorized workflows.
- Preserve audit history.

Retries must be bounded and idempotent. Replaying a job must not duplicate a benefit action, payment, notice, or resident submission.

### 3.7 Notification preferences

**Files:**
- `src/contracts/notification-preferences.ts`
- `src/services/notification-preferences.ts`

Responsibilities:

- Store resident communication preferences.
- Support approved communication channels.
- Track notification categories.
- Respect configured quiet hours and time zones.
- Validate access before changing preferences.

A failed notification must not be treated as proof that a resident received a notice.

### 3.8 Audit correlation

**File:**
- `src/services/audit-correlator.ts`

Responsibilities:

- Correlate events through explicit identifiers.
- Support resident-scoped audit timelines.
- Apply access restrictions to audit queries.
- Redact sensitive details by default.
- Preserve event identity and idempotency.

Correlation must use explicit resident, case, request, trace, and correlation identifiers. It must not guess identity from names, addresses, or loosely matching information.

### 3.9 Resident events

**File:**
- `src/contracts/resident-events.ts`

Responsibilities:

- Standardize resident workflow events.
- Validate event payloads.
- Define supported status transitions.
- Provide access-evaluation helpers.
- Identify overdue events.

Agency permissions and resident ownership must be derived from trusted server-side authentication and authorization context, not accepted as authoritative merely because a client supplied them.

## 4. Request and data flow

The intended service flow is:

1. An authenticated actor submits a request.
2. The API validates the request schema.
3. Authorization checks verify the actor's role and scope.
4. Resident ownership and agency boundaries are enforced.
5. The relevant domain service validates the requested operation.
6. The repository persists the change using concurrency controls.
7. An audit event is recorded.
8. An outbox or equivalent reliable delivery mechanism records downstream work.
9. Notification or queue workers process eligible tasks.
10. The resulting event can be retrieved through an authorized resident or administrative timeline.

No client request should bypass the authorization and domain-service layers by writing directly to protected tables.

## 5. Trust boundaries and authorization

The architecture distinguishes:

- Resident-facing clients.
- Case-worker interfaces.
- Agency interfaces.
- Platform administration.
- Background workers.
- Database and queue infrastructure.
- External agency integrations.

Every trust boundary requires explicit validation.

### Authorization requirements

- Residents may access only records they are authorized to view.
- Case workers must be restricted to assigned or otherwise authorized cases.
- Agency workers must be restricted to their authorized agency scope.
- Agency administrators must not automatically receive platform-wide access.
- Platform administrators must use controlled privileged access.
- Background workers must use dedicated service identities.
- Privileged access should be logged and periodically reviewed.

Role names alone are not sufficient authorization. Each operation must verify the applicable resource scope.

## 6. Consent and information governance

Consent records should identify:

- The resident.
- The purpose.
- The scope of authorization.
- The consent version.
- The effective status.
- The relevant timestamps.
- The actor or process that recorded the event.

The system must distinguish consent from other lawful bases for processing.

Revocation should prevent future operations that depend on the revoked consent, subject to applicable law and documented exceptions.

Retention, deletion, legal holds, and agency recordkeeping requirements must be implemented through separately reviewed policies.

## 7. Rights notices and acknowledgments

A rights notice should preserve:

- Notice identity.
- Notice version.
- Delivery channel.
- Delivery status.
- Relevant timestamps.
- Acknowledgment status.
- Available review instructions.

The system should preserve the exact notice version presented to the resident.

An acknowledgment must never be interpreted as:

- A waiver of appeal rights.
- Agreement with a determination.
- Consent to unrelated information sharing.
- Admission of wrongdoing.
- Confirmation that the resident understood every legal consequence.

## 8. Appeal workflow

The appeal coordination layer should support:

- Appeal registration.
- Evidence references.
- Status tracking.
- Review assignment.
- Deadline tracking.
- Administrative notes.
- Outcome recording by an authorized decision-maker.

Appeal deadlines and procedures must originate from authoritative agency rules or applicable law.

The system must not invent deadlines or treat an internal workflow status as a legally valid final determination.

A missed notification, failed queue job, or unavailable integration must be surfaced for human review rather than silently used to deny procedural access.

## 9. Action explanation requirements

Every resident-facing explanation should distinguish:

1. What administrative action occurred.
2. What information or source was used.
3. Which authoritative policy or determination supports the explanation.
4. What the resident can do next.
5. Whether additional review or appeal is available.
6. Where the resident can obtain human assistance.

The explanation service must not manufacture policy language or legal conclusions.

When source information is incomplete, the system should communicate that limitation instead of generating an unsupported explanation.

## 10. Audit and event architecture

Audit events should include, where applicable:

- Event ID.
- Event type.
- Actor identity and role.
- Resident or case reference.
- Correlation ID.
- Request or trace ID.
- Timestamp.
- Outcome.
- Source service.
- Sensitivity classification.

Audit records should be append-only through the application interface.

Corrections should be represented as additional events rather than silently rewriting historical events.

Sensitive payloads should be excluded or redacted unless there is a documented operational need and the requesting actor is authorized to access them.

Audit storage should be protected separately from ordinary application data.

## 11. Administrative resilience and recovery

The application should treat queue failures as operational events requiring controlled recovery.

Recommended safeguards:

- Bounded retry attempts.
- Exponential backoff where appropriate.
- Idempotency keys.
- Dead-letter quarantine.
- Manual review for unresolved failures.
- Authorized replay.
- Audit records for retry and resolution operations.
- Alerting for repeated or high-impact failures.

For database changes that trigger asynchronous work, use a transactional outbox pattern where possible.

A successful database transaction should not depend on an unreliable second operation to publish a queue message.

Replay must verify that the original operation has not already produced its intended effect.

## 12. Data protection

Production deployment requires:

- Encryption in transit.
- Encryption at rest.
- Secure secret management.
- Managed key rotation.
- Restricted database credentials.
- Restricted worker credentials.
- Secure backup storage.
- Tested restoration procedures.
- Access logging.
- Retention and deletion policies.
- Incident response procedures.

Sensitive resident data should not be placed in ordinary application logs, queue error messages, or notification previews.

Data retention and disclosure rules require jurisdiction-specific legal and agency review.

## 13. Resident accessibility and service continuity

The resident experience must support:

- Plain-language notices.
- Accessible interface design.
- Assistive technology compatibility.
- Language access.
- Human assistance.
- Alternative communication channels.
- In-person or other nondigital service pathways where available.

A resident must not lose access to an important service solely because a digital notification failed or the resident could not use an online interface.

Operational teams should be able to identify unresolved resident requests and provide appropriate follow-up.

## 14. Operational monitoring

Recommended metrics include:

| Area | Operational measure |
|---|---|
| Consent | Validation failures and revocation processing |
| Rights notices | Delivery and acknowledgment status |
| Appeals | Open appeals and deadline exceptions |
| Explanations | Missing source or policy references |
| Continuity | Unresolved service interruption risks |
| Notifications | Delivery failures and retries |
| Queues | Retry volume and dead-letter backlog |
| Audit | Missing correlation identifiers |
| API | Authentication and authorization failures |
| Database | Transaction and concurrency failures |

Metrics should be aggregated and should not expose unnecessary resident information.

High-impact failures should trigger documented escalation procedures.

## 15. Deployment architecture

The existing repository architecture includes:

- Fastify API runtime.
- TypeScript application services.
- Prisma/PostgreSQL persistence.
- Redis-backed asynchronous processing.
- BullMQ worker infrastructure.
- Automated testing and CI workflows.

Phase 8 domain services should remain independent of transport and infrastructure details.

API routes should validate input and invoke domain services. Repository adapters should handle persistence. Queue adapters should handle asynchronous processing. Audit adapters should provide durable event storage.

The architecture should avoid embedding database queries, HTTP request objects, or queue-specific behavior directly into domain contracts.

## 16. Integration requirements

Before production activation, the following integration work must be completed:

1. Connect each service to its actual repository adapter.
2. Confirm all database schemas and migrations.
3. Implement server-derived authorization context.
4. Connect audit writers to durable storage.
5. Implement transactional outbox delivery.
6. Connect notification delivery providers.
7. Configure dead-letter monitoring and alerting.
8. Verify queue idempotency.
9. Add API routes and request validation.
10. Integrate resident timelines with authorized access.
11. Test concurrency and failure recovery.
12. Review retention, consent, notice, and appeal policies with appropriate legal and agency authorities.

## 17. Implementation status

This document defines the Phase 8 architecture and intended integration boundaries.

The existence of service files and tests does not establish that the complete phase is integrated, validated, legally compliant, or production-ready.

Before release, verify:

- TypeScript compilation.
- Test imports and method signatures.
- Database migrations.
- Repository implementations.
- Authorization enforcement.
- Audit durability.
- Queue recovery.
- Integration tests.
- Security review.
- Accessibility review.
- Operational monitoring.

## 18. Open architecture decisions

The following decisions must be finalized during integration:

- Which authoritative agency rules define appeal deadlines?
- Which consent purposes require separate authorization?
- Which notice versions must be retained?
- What is the approved audit retention schedule?
- Which notification providers are supported?
- What is the maximum retry policy for each job category?
- Which failures require immediate human escalation?
- Which roles can access sensitive audit details?
- What are the approved resident-facing language and accessibility standards?
- Which integrations require agency-specific authorization?

## 19. Completion criteria

Phase 8 can be considered implementation-ready only after:

- All service contracts and implementations compile together.
- All tests pass against the actual service interfaces.
- Authorization is enforced at API and repository boundaries.
- Resident data is appropriately scoped.
- Audit events are durably persisted.
- Queue failures can be recovered safely.
- Appeal and notice workflows are verified.
- Accessibility and security reviews are completed.
- Operational procedures are documented.

**Phase 8 objective:** Build a more accountable, understandable, and resilient resident-services engine without replacing lawful human decision-making or weakening resident protections.
