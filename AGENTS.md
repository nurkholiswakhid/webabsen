# AI Coding Agent Instructions (`AGENTS.md`)

**Authoritative Governance:** Operational engineering rules for AI coding agents and developers implementing this repository.  
**Do NOT duplicate definitions from `docs/*`; always inspect and follow the owning specification.**

---

## 1. Documentation Authority and Hierarchy

1. [`docs/PRD.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/PRD.md) (`PRD_Absensi_OS_v1.2.md`) — Authoritative business scope, roles, and Class A/B/C rules.
2. [`docs/SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md) — Testable requirements & verification criteria.
3. [`docs/DATA_DICTIONARY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATA_DICTIONARY.md) & [`docs/ERROR_HANDLING.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ERROR_HANDLING.md) — Canonical enums, parameters, and rejection codes.
4. [`docs/TECH_STACK.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/TECH_STACK.md) & `docs/adr/*` — Approved libraries, versions, and security patterns.
5. [`docs/SYSTEM_ARCHITECTURE.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SYSTEM_ARCHITECTURE.md), [`docs/DATABASE_SCHEMA.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATABASE_SCHEMA.md), [`docs/API_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/API_SPECIFICATION.md), [`docs/SECURITY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SECURITY.md), [`docs/UI_UX_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/UI_UX_SPECIFICATION.md).

If a conflict appears between code and docs, **stop and verify against the owning specification before changing business behavior**.

---

## 2. Technology Stack & Repository Layout Constraints

- **Allowed Stack Only (`TECH_STACK.md`):** Node.js 22 LTS, TypeScript 5.7 (`strict: true`), Fastify 5, React 19 + Vite 6 + Tailwind CSS 4, PostgreSQL 17, `pg` + Drizzle ORM, Zod, `@node-rs/argon2`, `otpauth`, `qrcode`, `sharp`, `luxon`, `nodemailer`, `pino`, `node-cron`, `vitest`, `@playwright/test`.
- **Forbidden Additions:** Do NOT introduce unapproved dependencies (no Prisma, NestJS, Redis, face-recognition SDKs, telemetry SDKs, or UI component bloat) without an approved ADR.
- **Repository Structure:**
  - `src/server.ts`, `src/worker.ts` — API & background worker entrypoints
  - `src/modules/{shared,infra,audit,config,auth,master,attendance,history,corrections,anomalies,integrity,notifications,bootstrap}/`
  - `src/web/` — React SPA (`routes/`, `components/`, `api/`, `tokens/`)
  - `migrations/` — Versioned SQL migrations + triggers + DB roles
  - `compliance/` — Isolated `KONFIG-10` Class C self-check suite
  - `tests/{unit,integration,e2e,load}/`

---

## 3. Mandatory Engineering Rules

### 3.1 Authorization, Business Rules & Scope
1. **Never bypass server-side authorization (`C10`):** Every endpoint must enforce role, site scope (`site_supervisors`), ownership/exclusion checks (`approver != submitter && != subject`), and `Safe Mode` gates in backend route/service handlers. UI hiding is strictly cosmetic.
2. **Never trust client clocks or coordinates blindly (`ABSEN-02`, `LOKASI-08`):** Use `NOW()` / server UTC exclusively for persisted timestamps. Never substitute GeoIP for missing client coordinates.
3. **Never add out-of-scope features (`PRD §3.2`):** No payroll/overtime calculations, leave workflows, facial recognition, offline sync queues, native app wrappers, or shared kiosk logins.
4. **Never add Class C config keys (`KONFIG-03`, `KONFIG-05`):** Rules `C1`–`C21` must remain hardcoded invariants; `.env` must strictly reject unknown or business-setting keys at startup.

### 3.2 Database, Concurrency & Append-Only Integrity
5. **Never mutate or delete append-only records (`INTEGRITAS-01`, `05`, `AUDIT-03`):** Never write `UPDATE` or `DELETE` queries against `attendance_events` or `audit_logs` in application code (`app_user`).
6. **Never query `attendance_events` or `audit_logs` outside designated modules:** Only `integrity`, `attendance`, `corrections`, `history`, and `audit` touch those tables through documented module boundaries (`SYSTEM_ARCHITECTURE.md §3`).
7. **Always serialize employee attendance & lock `chain_heads` canonically (`DB-001`, `DB-002`):** Acquire `employees ... FOR UPDATE` first; perform Argon2id, `sharp`, and `AES-256-GCM` operations *outside* the chain-head lock; acquire `chain_heads` strictly in order: `ATTENDANCE_EVENTS` before `AUDIT_LOGS`.
8. **Never mutate schema without a migration (`migrations/*.sql`):** Every schema change requires an indexed, forward-compatible SQL migration and `locked_rules_level` check (`KONFIG-12`).
9. **Always fail closed on audit logging (`AUDIT-07`):** Any state mutation whose `audit_logs` insert fails must abort and roll back completely.

### 3.3 Security, Cryptography & Error Handling
10. **Never log secrets or credentials (`AUDIT-08`, `NOTIF-04`):** Plaintext/hashed PINs, passwords, TOTP secrets, recovery codes, device tokens, and peppers must never enter `audit_logs`, `pino` logs, notifications, or API error payloads.
11. **Never persist rejected selfies (`FOTO-04`):** Any failure during Stage 2 must purge temporary encrypted photo artifacts in `finally {}` before returning the error.
12. **Never invent undocumented endpoints or error codes (`API_SPECIFICATION.md`, `ERROR_HANDLING.md`):** Return exact `Appendix B` codes and Indonesian user messages; validate every payload with Zod.
13. **Never ship without passing tests:** Do not ignore, skip (`it.skip`), or weaken failing unit, integration, concurrency, or `KONFIG-10` compliance assertions.
14. **Preserve documentation sync:** Update affected `docs/*` specs and [`DOCUMENTATION_AUDIT.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DOCUMENTATION_AUDIT.md) whenever an approved engineering decision changes.
