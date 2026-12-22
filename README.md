# FSSA Auto Apply — BEAST 3.0
Indiana Public Benefits Intake, Case Management, and Resident Action Intelligence

- **Repository:** Pat333-ux/fssa-auto-apply
- **Platform:** BEAST System 3.0
- **Organization:** New World Order Health and Wellbeing Ministries DAO LLC
- **Runtime:** Node.js / TypeScript
- **License:** See repository configuration

> **Important:** This repository is an independent software development project. It is not an official Indiana FSSA system, is not HIPAA-certified, and carries no government approval, agency authorization, or eligibility determination authority.

## 1. Project Overview
`fssa-auto-apply` is a public-benefits intake and case-management runtime within the BEAST System 3.0 ecosystem supporting SNAP, Medicaid, TANF, CCDF, and LIHEAP coordination.

## 2. Core Capabilities
- **Intake & Case Management:** Applications, consent records, agency notices, obligations, and program coordination.
- **Deadline Intelligence:** BullMQ and Redis worker scanning overdue obligations, 72-hour reminders, and redeterminations via outbox idempotency keys.
- **Resident Action Intelligence:** Priority evaluation, recommendations, lifecycle transitions, and audited processing records.

## 3. Technology Architecture
- **Runtime & Language:** Node.js, TypeScript, TSX
- **API & Validation:** Fastify 5, Zod, JOSE
- **Data & Queue:** PostgreSQL, Prisma 6 (`ProcessedOutboxEvent`), BullMQ, Redis
- **Testing:** Vitest

## 4. Repository Structure
```text
fssa-auto-apply/
├── .github/workflows/phase7-verify.yml
├── docs/
├── prisma/migrations/20261222000000_add_processed_outbox_events/
├── scripts/smoke-check.ts
├── src/
│   ├── middleware/auth.ts
│   ├── routes/action-intelligence.ts
│   ├── services/action-event-processor.ts
│   ├── app.ts
│   └── worker.ts
├── tests/action-intelligence.integration.test.ts
├── DEPLOYMENT.md
└── package.json
