# Runtime Validation Report

**Generated**: 2026-12-08T12:42:35+07:00
**Target**: C:/Users/Nurkholis/Downloads/webabsen

## Summary

| Step | Status | Exit Code | Details |
|---|---:|---:|---|
| Environment capability | PASS | 0 | Docker daemon and Playwright were available |
| PostgreSQL migration/health | PASS | 0 | PostgreSQL 17.12 container healthy on 127.0.0.1:5433 |
| Startup | PASS | 0 | Fastify listened on port 3000; `/api/v1/setup/status` returned 200 |
| Typecheck | PASS | 0 | Strict TypeScript passed serially with a 4 GB Node heap |
| Production build | PASS | 0 | Vite/API build passed; bundle warning remains for a 545 KB JS chunk |
| Unit tests | PASS | 0 | 7 unit tests passed |
| Integration tests | PASS | 0 | 3 runtime integration test files; 3 integration flows passed |
| Database integrity | PASS | 0 | Constraints, append-only triggers, and chain guards passed |
| Playwright E2E | PASS | 0 | 2 Chromium flows passed |
| Build/typecheck | PASS | 0 | Strict TypeScript and Vite build passed |

**Overall**: NEEDS_SIGNOFF

The available core flows and data integrity gates pass. A final stakeholder sign-off remains required for unresolved open business decisions in `docs/PRD.md` and for the remaining master/configure/integrity endpoint domains that depend on those decisions.

## Capability Evidence

- Docker: available, `docker info` returned PostgreSQL-compatible engine 29.9.2.
- Node: available, `node --version` returned v24.21.0.
- Project target: Node.js 22, not currently available as the active host runtime.
- Playwright: available after Chromium/FFMPEG installation.
- Infra tier: PostgreSQL 17 Docker primary stack.
- Browser tier: Playwright primary stack.
- Legacy test assets: none discovered or user-provided; the Playwright suite was created for the migrated SPA.

## Critical Journeys

1. Setup status and unauthenticated protected-route rejection.
2. Employee login, session cookie, protected attendance status, and logout.
3. Stage 1 GPS denial and Stage 2 invalid attendance token rejection.
4. Correction submission authorization and short-reason rejection.
5. Database append-only, role, overlap, radius, and chain constraints.

## Defects Fixed

- Added `/api/v1/*` core routes to Fastify.
- Added canonical JSON/API error handling.
- Added CSRF and cookie/session guards for state-changing mutations.
- Added strict malformed JSON handling (`VALIDATION_ERROR`, 400).
- Added employee device/session creation and logout revocation.
- Added employee Stage 1/Stage 2 GPS and token validation.
- Added correction/makeup submission and approval/rejection boundaries.
- Made Vitest integration execution serial to remove fixture races.
- Made database integrity SQL rerun-safe against existing test sequence values.

## Known Gaps

- Host runtime is Node 24 rather than Node 22.
- Master/config/governance/admin domains contain UI routes but still need the complete server implementations and integration tests for every endpoint inventory item.
- Full 50-concurrency attendance burst and 200 req/min load test were not executed in this validation pass.
- Browser tests cover preview/role navigation, not a real database-backed login and complete live-camera flow.
