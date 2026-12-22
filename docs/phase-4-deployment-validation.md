
# Phase 4 — Production Deployment Validation

## 1. Purpose

This document defines the validation requirements for deploying
Resident Action Intelligence 2.0 into the BEAST 3.0 FSSA runtime.

Phase 4 introduces:

- Persistent resident action records.
- Persistent recommendations.
- Lifecycle transition history.
- Tamper-evident audit records.
- Authentication enforcement.
- Role-based authorization.
- Resident resource ownership checks.
- Protected action API routes.
- Security and integration tests.

Deployment must not proceed until the applicable acceptance
criteria have been reviewed and satisfied.

---

## 2. Deployment prerequisites

Confirm the following infrastructure is available:

- Node.js version supported by package.json.
- PostgreSQL database.
- Redis service if required by the existing application workers.
- Configured application authentication provider.
- Secure environment variable management.
- Production logging and monitoring.
- Database backup and recovery procedures.

Do not use production resident data for development tests.

---

## 3. Environment configuration

Required configuration must be documented and supplied through
the deployment environment.

Example configuration:

```env
NODE_ENV=production
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE
REDIS_URL=redis://HOST:6379

AUTH_ISSUER=https://identity.example.org/
AUTH_AUDIENCE=beast-api

ACTION_AUDIT_HMAC_SECRET=REPLACE_WITH_SECRET_MANAGER_VALUE
ACTION_AUDIT_READ_ENABLED=true
```

Security requirements:

- Never commit real credentials.
- Never place production secrets in GitHub source files.
- Use a secret manager for database credentials and HMAC keys.
- Use TLS for production database and service connections.
- Use separate credentials for development, testing, and production.
- Do not reuse HMAC secrets across unrelated environments.
- Rotate compromised secrets through a documented recovery process.

The values above are examples, not production credentials.

---

## 4. Database validation

Before applying migrations:

1. Confirm the target database.
2. Verify that a current backup exists.
3. Review existing Prisma migrations.
4. Compare the supplied Prisma schema with the actual repository schema.
5. Confirm that migration SQL matches the generated database structure.
6. Verify foreign keys and indexes.
7. Confirm that existing FSSA models and records remain intact.

Run:

```bash
npx prisma validate
```

Review the migration plan:

```bash
npx prisma migrate status
```

Apply migrations in a controlled environment:

```bash
npx prisma migrate deploy
```

Regenerate the Prisma client:

```bash
npx prisma generate
```

Do not use `prisma migrate reset` against production.

After migration, verify that the following tables exist:

- ResidentAction
- ActionRecommendation
- ActionLifecycleTransition
- ActionAuditEvent

Confirm that foreign-key constraints and unique indexes are present.

---

## 5. Application validation

Confirm the application can:

- Create a resident action.
- Retrieve an existing resident action.
- Update an action where permitted.
- Complete an action.
- Dismiss an action with a recorded reason.
- Approve an action with a recorded reason.
- Retrieve action audit history.
- Verify audit-chain integrity.

Verify that service operations persist their changes to PostgreSQL.

Do not treat an in-memory implementation as production persistence.

---

## 6. Authentication validation

Verify that:

- Requests without valid credentials receive HTTP 401.
- Invalid signatures are rejected.
- Expired tokens are rejected.
- Issuer and audience are checked.
- The authentication provider validates token claims.
- Revocation and key-rotation procedures are documented.
- Authentication failures do not disclose sensitive information.

The authentication middleware must receive a cryptographically verified
principal from the configured token verifier.

---

## 7. Authorization validation

Verify the following access boundaries:

| Operation | Resident | Caseworker | Operator | Administrator |
|---|---|---|---|---|
| Read own action | Yes | Yes | Yes | Yes |
| Read another resident's action | No | Policy-controlled | Policy-controlled | Policy-controlled |
| Create action | Yes | Yes | Yes | No by default |
| Update action | Yes | Yes | Yes | No by default |
| Complete action | Yes | Yes | No | No |
| Dismiss action | Yes | Yes | No | No |
| Approve action | No | No | Yes | Yes |
| Read audit history | No | No | Yes | Yes |
| Verify audit integrity | No | No | Yes | Yes |
| Manage system | No | No | No | Yes |

All access must be enforced server-side.

Resident ownership must be resolved through trusted records.

Administrative access must be logged and reviewed.

---

## 8. Audit integrity validation

Confirm that audit records:

- Receive unique event identifiers.
- Have an ordered sequence.
- Reference the preceding event hash.
- Use the configured HMAC-SHA256 key.
- Cannot be silently modified without detection.
- Are retrievable for authorized review.
- Can be verified after application restart.

Test the following failure scenarios:

- Missing HMAC secret.
- Invalid HMAC secret length.
- Duplicate event identifier.
- Duplicate sequence number.
- Modified audit metadata.
- Missing audit record.
- Invalid previous hash.
- Concurrent audit writes.

A failed integrity check must be treated as a security incident
requiring investigation.

Application-level hash verification alone does not make a database
immutable. Production deployments should restrict database update
and delete privileges on audit records and consider independent
tamper-resistant audit exports.

---

## 9. Automated test validation

Run the existing project test suite:

```bash
npm test
```

Run TypeScript compilation:

```bash
npx tsc --noEmit
```

Run Prisma validation:

```bash
npx prisma validate
```

Run the focused security test:

```bash
npx vitest run tests/integration/action-intelligence-security.test.ts
```

If Vitest is not installed or configured, use the test runner already
configured in package.json and update this command accordingly.

Deployment acceptance requires:

- No unresolved TypeScript errors.
- No failing required tests.
- No unreviewed database migration errors.
- No known critical or high-severity security findings.
- Verified authentication and authorization behavior.

---

## 10. API integration validation

Confirm that the HTTP framework adapter:

- Registers the intelligence action routes.
- Passes the original request identity to authentication.
- Uses the configured authorization middleware.
- Validates request bodies before service execution.
- Enforces request size limits.
- Applies rate limiting.
- Uses consistent error response formats.
- Does not expose internal stack traces.
- Records appropriate operational events.

The framework-neutral route handler must be connected to the
repository's actual HTTP server before these routes are considered live.

---

## 11. Privacy and resident protection

Before handling real resident information:

- Review applicable HIPAA requirements where protected health
  information is involved.
- Review applicable federal and Indiana privacy requirements.
- Establish appropriate consent and disclosure procedures.
- Apply least-privilege access controls.
- Avoid placing unnecessary personal information in logs.
- Establish retention and deletion policies.
- Document incident response responsibilities.
- Review third-party processor and hosting arrangements.

Do not assume that a system is HIPAA compliant merely because
encryption and audit logging are implemented.

Obtain an appropriate legal and security review before production
use involving regulated information.

---

## 12. Deployment sequence

Recommended deployment sequence:

1. Complete code review.
2. Run unit and integration tests.
3. Validate Prisma schema and migrations.
4. Back up the target database.
5. Deploy migrations.
6. Deploy application services.
7. Verify health endpoints.
8. Verify authentication.
9. Verify authorization.
10. Execute non-production action workflows.
11. Verify audit integrity.
12. Review application logs and monitoring.
13. Approve production release.

Use a staged rollout with a rollback plan.

---

## 13. Rollback and recovery

Document:

- Previous application image or release identifier.
- Database backup location.
- Migration recovery strategy.
- Secret rotation procedure.
- Queue recovery procedure.
- Audit preservation requirements.
- Incident escalation contacts.

Do not delete audit evidence during rollback.

Database rollback must be planned separately from application
rollback because schema changes may not be safely reversible.

---

## 14. Production acceptance criteria

Phase 4 can be considered implementation-complete when:

- [ ] Prisma schema validates.
- [ ] Migrations match the actual database schema.
- [ ] Resident action records persist.
- [ ] Recommendations persist.
- [ ] Lifecycle transitions persist.
- [ ] Audit records persist.
- [ ] Audit integrity verification succeeds.
- [ ] Authentication is integrated with a verified token provider.
- [ ] Authorization is enforced on every protected route.
- [ ] Resident ownership is checked against trusted records.
- [ ] Security integration tests pass.
- [ ] TypeScript compilation succeeds.
- [ ] API routes are registered with the actual server.
- [ ] Deployment and rollback procedures are documented.
- [ ] Security and privacy review is complete.

A completed checklist must be supported by test results and
deployment evidence. Documentation alone does not establish
production readiness.

---

## 15. Phase 4 completion statement

Phase 4 establishes the intended production-hardening architecture
for Resident Action Intelligence 2.0.

It provides the persistence, audit, authentication, authorization,
API, and validation foundations required for the next stage of BEAST 3.0.

Completion of these implementation files does not mean that the
system has been deployed, independently audited, or approved for
production.

The next development phase should focus on end-to-end integration,
operational observability, reliability testing, and controlled
deployment readiness.
