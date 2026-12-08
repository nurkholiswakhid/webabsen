# Deployment and Operations Guide (`DEPLOYMENT.md`)

**Authoritative Owner:** Production Topology, Container Packaging, Backup/Restore, Upgrades (`KONFIG-12`), and Initial Bootstrap (`KONFIG-11`)  
**Cross-References:** [`ENVIRONMENT_CONFIGURATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ENVIRONMENT_CONFIGURATION.md), [`TECH_STACK.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/TECH_STACK.md)

---

## 1. Deployment Topology (`KONFIG-01`, `KONFIG-02`)

Each company runs an isolated single-tenant installation composed of 4 Docker Compose services on a hardened Linux host (`Ubuntu 24.04 LTS` or `Debian 12` with `chrony` NTP sync `NFR-006`):

1. **`caddy` (Reverse Proxy):** Terminates TLS 1.2/1.3 (required for browser GPS & `getUserMedia`), forwards `/api/*` and SPA traffic to `app:3000`.
2. **`app` (Fastify API + Static SPA):** Runs `node dist/server.js` under non-root UID, connects as `app_user` to PostgreSQL 17, runs `KONFIG-10` boot check before traffic readiness.
3. **`worker` (Background Daemon):** Runs `node dist/worker.js` using identical image & domain code; executes `00:05` checkpoint dispatch, `00:15` `ANOMALI-08` scan, weekly `FOTO-07` / `MASTER-06` / `INTEGRITAS-04` jobs, daily `KONFIG-10` check, and `email_outbox` retries under PostgreSQL advisory locks.
4. **`postgres` (PostgreSQL 17):** Isolated DB network; hosts `public` production database and isolated `compliance_test` database (`ADR-004`).

Persistent Volumes:
- `pg_data` (DB storage)
- `photo_vault` (`/var/lib/webabsen/photos`, separate mount/backup from DB)
- `checkpoint_worm` (`/mnt/checkpoints`, **physically separate volume or off-host S3 Object-Lock bucket** per `INTEGRITAS-07`)

---

## 2. Initial Installation Bootstrap (`KONFIG-11`)

1. Provision PostgreSQL 17 and execute `pnpm run db:provision-roles` (`migrator_role`, `app_user`, `retention_maintainer`) + `pnpm run db:migrate` (as `migrator_role`).
2. Generate one-time setup token via `node dist/cli/init-setup-token.js` (prints `/persiapan-awal?token=...` once to console).
3. Appointed **Installer** (`PRD §17.4`) visits `/persiapan-awal`, enters company details, creates `>=2` HR Admins, `>=1` Auditor, `>=1` site (coords, radius, timezone, `>=1` shift, `>=1` Supervisor), and initial employees.
4. Confirm minimum constraints pass (`MASTER-09`) → system validates initial config (`KONFIG-06`), marks `setup_completed_at`, deletes `setup_token_hash`, and permanently disables `/persiapan-awal` & `/api/v1/setup/*` (`410 Gone`). Non-employee staff receive onboarding links to configure passwords & TOTP.

---

## 3. Manual Update & Anti-Downgrade Procedure (`KONFIG-12`)

Updates never run automatically without operator confirmation and never load external telemetry (`KONFIG-13`):
1. Operator confirms recent verified off-site backup exists (passed via `--confirm-backup-taken` flag on upgrade CLI, updating `last_backup_confirmed_at`).
2. Pull signed release image & verify SHA-256 checksum against published vendor signature (`KONFIG-09`, `§17.5`).
3. Run migration pre-flight check: verifies new binary's `LOCKED_RULES_LEVEL >= system_installation.locked_rules_level`. Lower level **aborts immediately (`KONFIG-12`)**.
4. Apply forward-only SQL migrations (`migrator_role`), update `core_version` & `core_checksum`, restart `app` and `worker` (which automatically trigger `KONFIG-10` post-update Compliance Self-Check).

---

## 4. Backup, Retention Pruning, and Restore (`§12.3`, `INTEGRITAS-09`, `11`)

- **Daily Encrypted Backups:** Cron/systemd timer dumps `pg_dump` (encrypted with age/GPG public key) + `photo_vault` incremental snapshot + `checkpoint_worm` to off-site encrypted storage (`30–90 days` retention, default `30d`), meeting **RPO ≤ 24 h / RTO ≤ 8 h**.
- **Semi-Annual Restore Drill:** Test restoration to isolated staging host every 6 months and log drill outcome.
- **Legitimate Restore Incident (`INTEGRITAS-09`):** If a production restore reverts `attendance_events` or `audit_logs` `seq` behind the latest external checkpoint, Auditor runs `POST /integrity/verify` (reports `Tidak Utuh`), verifies backup validity out-of-band, and records an `"Insiden Pemulihan"` acknowledgment.
- **Annual Segment Pruning (`INTEGRITAS-11`):** Scheduled privileged `retention_maintainer` CLI runs annually after `records_and_audit_retention_years` expires: verifies segment integrity → inserts `chain_segment_anchors` row → deletes expired segment rows in 1 transaction → records `audit_logs` entry.
