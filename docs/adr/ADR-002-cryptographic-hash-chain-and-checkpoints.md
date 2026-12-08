# ADR-002: Dual Gapless Hash Chains, External Checkpoints, and Retention Segment Pruning

- **Status:** Proposed (Pending Engineering Sign-Off)
- **Date:** 2026-12-08
- **Related Requirements:** `INTEGRITAS-01`–`11`, `AUDIT-03`, `07`, `FOTO-04`, `06`, `NFR-001`

## Context
`PRD_Absensi_OS_v1.2.md` mandates two separate append-only hash chains (`attendance_events` and `audit_logs`) with gapless sequential numbering (`seq = 1, 2, 3...`), atomic insertion of event + audit log in the same transaction (`INTEGRITAS-10`), decoupling of encrypted photo blobs from the chain (`§3.9`), daily external checkpoints at `00:05` (`INTEGRITAS-07`), and annual retention purging (`INTEGRITAS-11`, 5–10 years) without breaking verification of surviving records.

## Decision
1. **Canonical Serialization & SHA-256:** Each chained row computes `SHA-256` over a versioned canonical UTF-8 JSON representation (fixed sorted keys, deterministic ISO-8601 UTC timestamps, explicit nulls) concatenated with `seq` and `prev_hash`. Genesis `prev_hash` is a domain-separated 64-hex constant (`GENESIS_ATTENDANCE_V1`, `GENESIS_AUDIT_V1`).
2. **Deadlock-Free Chain Head Locking:** Maintain a 2-row `chain_heads` table (`ATTENDANCE_EVENTS`, `AUDIT_LOGS`). Whenever a transaction writes to `attendance_events`, it **always locks `ATTENDANCE_EVENTS` before `AUDIT_LOGS`** via `SELECT ... FOR UPDATE`. All slow operations (Argon2id, image decoding, AES-256-GCM encryption, disk I/O) run **outside** this lock so lock hold time stays `< 10 ms`.
3. **Photo Decoupling:** `attendance_events` stores only `photo_hash` (`SHA-256` of normalized plaintext JPEG bytes); raw photos are AES-256-GCM encrypted in external storage. Retention deletion erases ciphertext files while leaving `photo_hash` intact.
4. **Annual Segment Pruning Anchors:** Before deleting expired calendar-year segments (`≥ retention_years`), a privileged retention job verifies the segment, records a permanent row in `chain_segment_anchors` (`segment_year`, `start_seq`, `end_seq`, `start_prev_hash`, `closing_hash`), and deletes rows atomically. Verification (`INTEGRITAS-04`) loads anchors to bridge pruned segments seamlessly.
5. **External Checkpoints (`00:05`):** Worker writes signed/hashed daily checkpoint JSON files to an out-of-DB storage path/bucket AND dispatches via email to all active Auditors. Integrity verification evaluates internal chain continuity first (`Tidak Utuh` takes highest precedence), then verifies external checkpoint availability/match (`Utuh` vs `Tidak Dapat Diverifikasi`).

## Consequences
- **Positive:** Eliminates SQL sequence gaps on transaction rollback, prevents chain-lock deadlocks, preserves `<5s P95` latency at `200 req/min`, and satisfies both UU PDP retention erasure and multi-year hash verification.
- **Limitations (Threat Model):** Hash chains + checkpoints **detect** tampering after a checkpoint; they cannot stop a host/DBA attacker who compromises both the database AND the external checkpoint destination + Auditor email before the next checkpoint.
