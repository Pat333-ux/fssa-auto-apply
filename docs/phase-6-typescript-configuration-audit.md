# Phase 6 — TypeScript Configuration Audit

## 1. Purpose

This document records the TypeScript compiler configuration
supplied for the fssa-auto-apply repository.

The objective is to establish compatibility requirements for
the Phase 4 and Phase 5 integration components.

This is a configuration review, not a successful compilation
or production certification.

## 2. Confirmed Compiler Configuration

| Setting | Configured Value |
|---|---|
| target | ES2022 |
| module | NodeNext |
| moduleResolution | NodeNext |
| rootDir | src |
| outDir | dist |
| strict | true |
| esModuleInterop | true |
| skipLibCheck | true |
| forceConsistentCasingInFileNames | true |
| resolveJsonModule | true |
| sourceMap | true |

## 3. Source Inclusion

Included:

- src/**/*.ts

Excluded:

- node_modules
- dist
- tests

The compiler is configured to compile application source
files under src.

Test files are excluded from the production TypeScript build.
Vitest remains responsible for executing the test suite.

## 4. Module Compatibility

The project uses:

- package.json type: module
- TypeScript module: NodeNext
- TypeScript moduleResolution: NodeNext

This is an ES module configuration.

Relative imports in compiled application code must follow
NodeNext module-resolution requirements.

For local TypeScript source imports, use the emitted JavaScript
extension where required by Node.js ESM conventions.

Example:

import { ActionEngine } from "./action-engine.js";

Do not assume that extensionless relative imports will work
in the compiled Node.js application.

## 5. Root and Output Directories

Source root:

src/

Compiled output:

dist/

The configured application scripts expect:

- dist/index.js
- dist/worker.js

Therefore, the repository must contain corresponding source
entry points:

- src/index.ts
- src/worker.ts

Their existence and implementation must be inspected before
integration changes are made.

## 6. Strict Type Checking

The strict compiler setting is enabled.

New integration code must account for:

- Explicit types.
- Nullable values.
- Undefined values.
- Function return types.
- Safe handling of external input.
- Correct asynchronous return types.
- Prisma-generated type compatibility.
- Fastify request and response types.

Avoid using any as a substitute for proper integration types.

## 7. Integration Risks

The following risks require verification:

1. Relative import extensions may not follow NodeNext conventions.
2. Source files outside src are not part of the production build.
3. Tests are excluded from the production compiler configuration.
4. Files imported from outside rootDir may cause compiler errors.
5. Entry-point files must match package.json scripts.
6. Prisma-generated client types must be available during compilation.
7. Existing files must not be overwritten without inspection.

## 8. Required Validation

The following commands should be executed after repository
inspection and integration:

npm ci

npm run prisma:generate

npm run build

npm test

The actual command results must be recorded before marking
the corresponding validation complete.

## 9. Phase 6 Acceptance Criteria

- Existing source entry points identified.
- NodeNext import compatibility verified.
- TypeScript root and output paths confirmed.
- Strict type errors resolved.
- Production build completes successfully.
- Test suite executes independently.
- Prisma client generation succeeds.
- API and worker compilation verified.

## 10. Audit Status

Package configuration: REVIEWED

TypeScript configuration: REVIEWED

API entry point: PENDING

Worker entry point: PENDING

Prisma schema compatibility: PENDING

Runtime compilation: PENDING

Automated test execution: PENDING

Production readiness: NOT ESTABLISHED
