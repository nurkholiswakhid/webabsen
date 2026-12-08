# ADR-004: Isolated Compliance Self-Check (`KONFIG-10`) and Safe Mode Enforcement

- **Status:** Proposed (Pending Engineering Sign-Off)
- **Date:** 2026-12-08
- **Related Requirements:** `KONFIG-09`, `KONFIG-10`, `KONFIG-12`, `C19`, `Appendix B` (`SISTEM-MODE-AMAN`)

## Context
`KONFIG-10` mandates running automated verification of all Class C locked anti-manipulation rules (`C1`–`C21`) in an isolated internal test environment (separate from production data) on every application startup, after every update, and daily. Any failure must transition the installation into **Safe Mode**, rejecting all attendance attempts with `SISTEM-MODE-AMAN` while keeping read-only views accessible and alerting HR Admins and Auditors.

## Decision
1. **Isolated Ephemeral Test Schema (`compliance_sandbox`):** Maintain a dedicated PostgreSQL database/schema (`compliance_test`) isolated from production `public` schema. Upon each `KONFIG-10` run, migrations reset `compliance_test`, seed synthetic fixtures, and execute the **actual compiled production Fastify/domain services and DB triggers** via Vitest against `compliance_test` covering every `C1`–`C21` invariant (missing photo rejected, GPS failure rejected, duplicate open session rejected, direct `app_user` `UPDATE`/`DELETE` rejected, self-approval rejected, Class B out-of-bounds rejected, etc.).
2. **Production Schema & Manifest Guard:** Read-only inspect production `pg_catalog` privileges/triggers on `attendance_events` and `audit_logs` to confirm immutability protections remain enabled in production, and verify runtime `core_checksum` matches the embedded build manifest (`KONFIG-09`).
3. **Fail-Closed Safe Mode Gate:** Store Safe Mode state in `system_installation.safe_mode_active`. Middleware on all attendance check-in/out and Correction/Susulan approval mutations blocks execution with HTTP 503 `SISTEM-MODE-AMAN` while allowing read-only history, integrity verification, audit logs, and remediation views (`KONFIG-10`). Note: `SISTEM-MODE-AMAN` attendance attempts still log to `audit_logs` (`Berhak Susulan = Ya`).

## Consequences
- **Positive:** Tests real production code paths and real PostgreSQL triggers without ever inserting synthetic records into production hash chains (`attendance_events` / `audit_logs`).
- **Trade-offs:** Adds ~5–15 seconds to application startup/upgrade boot time and requires `compliance_test` DB privilege during bootstrap/worker execution.
