# ADR-001: Core Technology Stack and Modular Monolith Architecture

- **Status:** Proposed (Pending Engineering Sign-Off)
- **Date:** 2026-12-08
- **Decision Makers:** Architecture, Backend, Database, Security, and DevOps Leads

## Context
The system requires strict server-side enforcement of attendance rules, gapless cryptographic hash chains, atomic event+audit persistence, per-company self-hosted deployment (`KONFIG-01`, `KONFIG-02`), zero outbound telemetry (`KONFIG-13`), and sustained load of `200 attendance submissions/minute` (`NFR-001`).

## Decision
Adopt a **Single-Repository TypeScript Modular Monolith** powered by **Node.js 22 LTS**, **Fastify 5**, **React 19 + Vite 6 + Tailwind CSS 4**, **Drizzle ORM + `pg`**, **PostgreSQL 17**, and a co-packaged **Worker entrypoint** sharing the same compiled domain modules and Docker image.

## Rationale
1. **Atomic Invariants Without Distributed Overhead:** `INTEGRITAS-10` mandates storing `attendance_events` and `audit_logs` within one ACID transaction. A modular monolith backed by a single PostgreSQL 17 database guarantees atomicity natively.
2. **Database Integrity Features:** PostgreSQL 17 natively supports partial unique indexes (`VALID-01`, `VALID-02`), `FOR UPDATE` row locks (`VALID-06`, `DB-002`), `REVOKE UPDATE, DELETE` role boundaries, and `BEFORE UPDATE OR DELETE` PL/pgSQL triggers (`INTEGRITAS-01`, `05`).
3. **Full-Stack Schema Parity:** Sharing TypeScript types, Zod validation schemas, Appendix B error codes, and Class B Safe Bounds between API, worker, compliance tests, and React frontend eliminates contract drift.
4. **Operational Simplicity for Self-Hosting:** Companies deploy 3 deterministic containers (`app`, `worker`, `postgres`) + reverse proxy (`caddy`) with zero external SaaS dependencies.

## Alternatives Considered
- **Microservices + Message Broker:** Rejected due to unnecessary operational complexity at `~3.3 req/s` average load and broken cross-service `INTEGRITAS-10` atomicity.
- **Next.js Full-Stack Monolith:** Rejected to avoid mixing React Server Components with Fastify API isolation, background job workers, and isolated `KONFIG-10` compliance test execution.
- **Go Backend + TypeScript Frontend:** Viable, but introduces dual-language duplication of complex validation rules (`KOREKSI-04`, `ANOMALI-01..10`, Class B bounds).

## Consequences
- **Positive:** Fast development velocity, deterministic SQL transactions, uniform TypeScript tooling, easy on-prem/VPS deployment.
- **Negative / Constraints:** Must deploy on Debian/glibc container base for reliable native `@node-rs/argon2` and `sharp` binaries; requires strict module import boundaries enforced via ESLint/code review to prevent monolith spaghetti.
