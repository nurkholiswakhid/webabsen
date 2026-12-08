# Product Requirements Document (PRD)

**Document Owner:** Product & Business Analysis  
**Authoritative Source:** [`PRD_Absensi_OS_v1.2.md`](file:///c:/Users/Nurkholis/Downloads/PRD_Absensi_OS_v1.2.md) (Version 1.2, 8 December 2026)  
**Document Status:** Draft Pending Stakeholder Re-Approval of v1.2 Changes (see Section 11)  

---

## 1. Document Governance and Traceability Note

This document translates and normalizes the finalized Indonesian source specification (`PRD_Absensi_OS_v1.2.md`) into professional technical English as the **Single Source of Truth for business objectives, scope, roles, business rules, and approved policies**.

- All original source requirement identifiers (`AUTH-*`, `ABSEN-*`, `VALID-*`, `LOKASI-*`, `FOTO-*`, `RIWAYAT-*`, `KOREKSI-*`, `ANOMALI-*`, `INTEGRITAS-*`, `AUDIT-*`, `MASTER-*`, `KONFIG-*`, `NOTIF-*`) are preserved verbatim.
- **Version Reconciliation:** Version 1.2 supersedes the earlier v1.0 baseline (calendar-day WIB attendance, single `Asia/Jakarta` timezone, absence of shifts/overnight support, unregistered devices, and TBD security/retention parameters). Pending formal stakeholder re-approval noted in the source v1.2 header (`§17`), all v1.2 policies are preserved without silent alteration, and unresolved legal/operational decisions are explicitly flagged in Section 11.
- Detailed software-testable requirements, data schemas, API contracts, UI flows, and security implementations reside in their respective downstream specifications (`SRS.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `UI_UX_SPECIFICATION.md`, `SECURITY.md`).

---

## 2. Product Overview and Business Objectives

### 2.1 Background and Problem Statement
Outsourcing service providers deploy employees (`Karyawan OS`) across multiple client-owned physical sites. Manual or weakly verified attendance tracking creates direct financial risk (wages billed or paid for unworked hours) and client-trust risk (disputed site attendance reports) due to buddy punching (`titip absen`), device clock tampering, off-site check-ins, silent retroactive record edits, and phantom ("ghost") employees.

### 2.2 Product Objectives
1. Record outsourced employee check-in and check-out events accurately per assigned site using server time, verified location, registered devices, and live camera selfies.
2. Prevent common attendance fraud vectors including buddy punching, device-time manipulation, off-site check-ins, duplicate submissions, and unauthorized retroactive edits (`M1`–`M18`).
3. Provide multi-layered, difficult-to-repudiate attendance evidence (without overclaiming absolute physical non-repudiation; see Section 10).
4. Produce reliable per-site and per-period attendance summaries as trusted input for payroll processing and client reporting.
5. Support multi-installation deployment where all companies run an identical core codebase configured via governed settings, while anti-manipulation rules remain locked against relaxation.

### 2.3 Core Guiding Principles
1. **Complete Accountability:** Every attendance record must establish who attended, when, where, and from which registered device; every invalid or failed attempt must leave a permanent audit trace.
2. **Bounded Configurability:** Company-specific presentation and operational settings may vary, but agreed anti-manipulation safeguards cannot be weakened by any company through any setting (`KONFIG-01`–`KONFIG-04`).

---

## 3. Product Scope and Exclusions

### 3.1 In-Scope Capabilities
- Master data management for employees, sites, shifts, site supervisors, and permanent/temporary assignments (`MASTER-*`).
- Employee PIN authentication with bound registered devices; non-employee username/password + TOTP authentication (`AUTH-*`).
- Two-stage check-in and check-out with server-side timestamps, fresh device GPS checks, and mandatory live camera selfies (`ABSEN-*`, `VALID-*`, `LOKASI-*`, `FOTO-*`).
- Automatic Work Session (`Sesi Kerja`) pairing supporting overnight shifts (`VALID-01`–`VALID-10`).
- Role-scoped attendance history, monthly summaries, rejected-attempt visibility, and sanitized CSV export (`RIWAYAT-*`).
- Hierarchical Attendance Correction (`Koreksi`) and Makeup Attendance (`Absensi Susulan`) workflows with locked-period Adjustment handling (`KOREKSI-*`).
- Ten non-blocking anomaly detection rules and weekly random photo sample review (`ANOMALI-*`, `FOTO-07`).
- Dual append-only cryptographic hash chains (`Kejadian Absensi` and `Audit Log`), daily external checkpoints, on-demand/weekly Integrity Verification, and fail-closed auditing (`INTEGRITAS-*`, `AUDIT-*`).
- Per-installation Class A/B/C configuration governance, automated Class C Compliance Self-Check, Safe Mode, one-time initial installer bootstrap, and anti-downgrade protection (`KONFIG-*`).
- In-app notifications and restricted mandatory email alerts (`NOTIF-*`).
- Responsive Indonesian-language web UI across mobile and desktop browsers.

### 3.2 Explicit Out-of-Scope Exclusions (Version 1.2)
The following capabilities are **strictly excluded** and must not be introduced:
1. Payroll calculations, overtime rates, allowances, or salary deductions (summaries report session counts and durations only).
2. Leave, sick, or absence-permit request and approval workflows (`izin`, `cuti`, `sakit`).
3. Automated facial recognition or biometric matching (photos serve strictly as human-reviewed visual evidence).
4. Native iOS or Android mobile applications (web application only).
5. Direct API integrations with client ERPs or third-party payroll systems.
6. Offline attendance capture or deferred synchronization (`§3.8`).
7. Shared multi-tenant hosting serving multiple companies within a single installation/database.
8. Direct login accounts or portal access for clients (site owners receive exported reports via HR Admin or Site Supervisor).
9. Shared attendance kiosks or multi-employee shared device tokens (`1 registered device token = 1 employee`).
10. Workday or public-holiday calendars that block attendance (site shifts are used solely for anomaly flagging; `VALID-10`).

---

## 4. Approved Policy Decisions (`PRD §3`)

| Policy ID | Approved Policy | Business Rationale |
|---|---|---|
| **POL-01** (`§3.1`) | **Mandatory Live Selfie:** Live camera capture required at every check-in and check-out; gallery/file uploads prohibited; photos from rejected attempts are **not saved**. | PINs can be shared; live photos deter buddy punching. |
| **POL-02** (`§3.2`) | **Site Geofence Radius (50–300 m):** One center coordinate and radius per site; default 100 m; HR Admin adjustable strictly within 50–300 m. Large areas must be split into multiple sites. | Prevents abuse via overly broad geofences. |
| **POL-03** (`§3.3`) | **Zero-Tolerance GPS Failure:** Any failure (permission denied, GPS off, >30 s timeout, accuracy > threshold, distance > radius) causes total rejection. No "proceed with warning flag" bypass. | Soft flags degrade into routine bypass loopholes. |
| **POL-04** (`§3.4`) | **Four-Role Separation of Duties:** Employee, Site Supervisor, HR Admin, Auditor. | Prevents a single actor from altering master/attendance data and self-approving without independent oversight. |
| **POL-05** (`§3.5`) | **One Installation = One Company; Locked Anti-Manipulation Rules:** Physical data separation per company; configuration separated into Class A (free), Class B (bounded), Class C (locked). | Allows multi-company deployment of one core codebase without exposing security loopholes. |
| **POL-06** (`§3.6`) | **Work Session Model (16 h Max):** Check-in + paired check-out form a `Sesi Kerja`, evaluated across midnight up to the session limit (default 16 h). | Supports overnight shifts cleanly without calendar-day split bugs. |
| **POL-07** (`§3.7`) | **Registered Device Binding:** Attendance permitted only from registered devices (default max 2 per employee); new device registration requires Site Supervisor approval. | Stops arbitrary unknown devices from submitting attendance with stolen PINs. |
| **POL-08** (`§3.8`) | **Online-Only Attendance:** Requires live server connectivity because official timestamps come solely from the server; technical failures use `Absensi Susulan`. | Prevents client clock spoofing and offline replay attacks. |
| **POL-09** (`§3.9`) | **Photo-Chain Decoupling:** Photos are stored encrypted outside the hash chain; only `photo_hash` enters `Kejadian Absensi`. | Allows retention deletion of personal photos without invalidating long-term chain integrity. |

---

## 5. User Roles and Business Authorization Model (`PRD §6`)

### 5.1 Identity & Role Combination Rules (`§6.1`)
- Every person holds **exactly one User ID**; shared accounts are forbidden.
- **Employees** authenticate with `Employee ID + PIN` (no employee directory/list shown; `AUTH-02`).
- **Site Supervisors, HR Admins, and Auditors** authenticate with `Username + Password` (+ mandatory TOTP for HR Admin & Auditor; configurable for Supervisor; `AUTH-12`).
- Dual-role individuals (`Employee + Site Supervisor`) use PIN for personal attendance and Username/Password for supervisory duties; credentials are never interchangeable.
- **Allowed Role Combination:** `Employee + Site Supervisor`.
- **Prohibited Role Combinations:** `Auditor` with any other role; `HR Admin + Site Supervisor`; `HR Admin + Employee`. HR Admins and Auditors are not attendance subjects.
- Every site with active employees must maintain at least **1 active Site Supervisor**; minimum company role counts are **2 active HR Admins** and **1 active Auditor** (2 recommended; `MASTER-09`).

### 5.2 Role Access Summary (`§6.2`)
1. **Employee (`Karyawan`):** Self check-in/out; view own history, photos, rejected attempts, notifications; submit own Corrections, Susulan, and device registration requests; change own PIN; accept privacy notice. No CSV export; zero access to others' data.
2. **Site Supervisor (`Supervisor Site`):** Assigned sites only—view summaries, history, photos, rejected attempts, site/employee audit logs; approve/reject Corrections (≤7 d from `Tanggal Sesi`), Susulan (≤7 d), and device registrations; perform face-to-face confirmation of new/reactivated employees (`MASTER-05`); review anomaly flags and weekly 5% photo samples (`FOTO-07`); submit Corrections/Susulan on behalf of site employees; revoke devices; export site CSV. Cannot mutate records or approve self-submitted/self-subject requests.
3. **HR Admin (`Admin HR`):** Manage master data (employees, sites, shifts, assignments, Supervisor accounts); reset employee PINs & Supervisor passwords; approve HR-routed/escalated Corrections, Susulan, and Supervisor device requests; propose/approve Class A/B settings (2nd HR Admin required for Class B loosening/two-way settings, site coordinates, HR/Auditor creation/deactivation, and developer access requests); lock reporting periods; view all records, photos, and audit logs; export CSV. Cannot modify/delete attendance events or audit logs, confirm new employees, submit Corrections/Susulan, or self-approve own loosening proposals; every action requires a written reason.
4. **Auditor (`Auditor`):** System-wide read-only access to all attendance records, photos, audit logs, active/historical settings, core version/checksum, Locked Rules Level, daily checkpoints, Integrity Verification, Compliance Self-Check results, and weekly master reports; run Integrity Verification; acknowledge backup restore incidents and weekly master reports; export CSV; self-reset password via registered email. Must be a distinct User ID from all HR Admins and organizationally independent from HR.

---

## 6. Functional Capabilities Summary

Detailed atomic software requirements for each module are owned by [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md) and traced directly to these source PRD sections:

- **9.1 Authentication, Identity & Registered Devices (`AUTH-01`–`AUTH-14`)**
- **9.2 Attendance Check-In & Check-Out (`ABSEN-01`–`ABSEN-10`)**
- **9.3 Work Session Validation (`VALID-01`–`VALID-10`)**
- **9.4 GPS Location Verification (`LOKASI-01`–`LOKASI-08`)**
- **9.5 Camera & Photo Verification (`FOTO-01`–`FOTO-08`)**
- **9.6 Attendance History & Reporting (`RIWAYAT-01`–`RIWAYAT-14`)**
- **9.7 Corrections & Makeup Attendance (`KOREKSI-01`–`KOREKSI-14`)**
- **9.8 Anomaly Detection (`ANOMALI-01`–`ANOMALI-10`)**
- **9.9 Data Integrity & Daily Checkpoints (`INTEGRITAS-01`–`INTEGRITAS-11`)**
- **9.10 Audit Logging (`AUDIT-01`–`AUDIT-08`)**
- **9.11 Master Data Governance (`MASTER-01`–`MASTER-10`)**
- **9.12 Per-Company Configuration & Multi-Installation (`KONFIG-01`–`KONFIG-15`)**
- **9.13 Notifications (`NOTIF-01`–`NOTIF-04`)**

---

## 7. Consolidated Business Rules (`PRD §11`)

1. One employee may hold at most **one open session (`Berlangsung`)** and **one session per `Tanggal Sesi`**.
2. Check-out is permitted only when an open session exists and at most once per session.
3. Open sessions exceeding the session limit (default 16 h) transition to `Tidak Lengkap` and can only be closed via approved `Koreksi`.
4. Official timestamps originate **exclusively from the server**; device clocks are never used.
5. Valid attendance requires: correct PIN, active employee status, registered device, valid location (accuracy + radius), and live camera selfie.
6. `Kejadian Absensi` and `Audit Log` records are strictly **append-only** through the application for all roles.
7. Corrections and Susulan require written justification and independent approval (approver ≠ submitter and approver ≠ subject).
8. Employee identity, site code/name, and site timezone are **snapshotted** onto each `Kejadian Absensi` so master edits never rewrite history.
9. All significant actions—successful, failed, or rejected—are permanently logged; any operation whose audit log write fails must abort (fail-closed).
10. All role and site access restrictions are enforced server-side.
11. Class C rules are immutable; Class B rules cannot leave hardcoded Safe Bounds and cannot be relaxed without a second HR Admin's approval.
12. New or reactivated employees cannot record attendance until physically confirmed by their Site Supervisor.
13. Configuration changes are non-retroactive (`settings_version` stored per event).
14. Locked `Periode Rekap` figures never mutate; post-lock approved corrections/makeups surface as `Penyesuaian` in the active open period.

---

## 8. Configuration Classification (`PRD Appendix A`) and Rejection Catalog (`PRD Appendix B`)

### 8.1 Configuration Classes
- **Class A (Free — 1 HR Admin + reason):** Company name/logo/colors, UI language (Indonesian default), Employee ID prefix (default `"OS-"`), installation reporting timezone, per-site timezone, site shift definitions (≥1/site), UI status/label display strings, CSV export column layout (8 mandatory columns fixed), privacy notice text (non-empty + location/photo disclosure), optional notification emails.
- **Class B (Bounded — 31 parameters within Safe Bounds):** Tightening allowed by 1 HR Admin; loosening or two-way adjustments require 2nd HR Admin approval (`KONFIG-07`). Complete numerical defaults, safe bounds, and strictness directions are specified in [`DATA_DICTIONARY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATA_DICTIONARY.md) and [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md).
- **Class C (Locked — `C1`–`C21`):** Zero setting keys; compiled invariants verified continuously via `KONFIG-10`.

### 8.2 Rejection Codes (`Appendix B`)
All 16 canonical rejection reason codes (`IDENTITAS-GAGAL`, `AKUN-TERKUNCI`, `PERANGKAT-DIBATASI`, `PERANGKAT-BELUM-TERDAFTAR`, `PERANGKAT-TERIKAT-LAIN`, `SESI-TERBUKA-ADA`, `SUDAH-MASUK-TANGGAL-INI`, `TIDAK-ADA-SESI-TERBUKA`, `LOKASI-IZIN-DITOLAK`, `LOKASI-GPS-NONAKTIF`, `LOKASI-AKURASI`, `LOKASI-LUAR-RADIUS`, `FOTO-GAGAL`, `TOKEN-TIDAK-VALID`, `SISTEM-GALAT`, `SISTEM-MODE-AMAN`) and their `Berhak Susulan` eligibility (`8` eligible, `8` ineligible) are authoritative in [`ERROR_HANDLING.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ERROR_HANDLING.md).

---

## 9. High-Level Acceptance Criteria (`PRD §16`)

Acceptance requires passing verification across five domains:
1. **Attendance & Validation:** PIN, registered device, live camera, GPS accuracy/radius, strict GPS rejection, single open session / single session per `Tanggal Sesi`, check-out requires open session, overnight session pairing (`22:00`–`06:00`), server-only timestamps, single-use `Token Absen`.
2. **Integrity & Audit:** Zero edit/delete capabilities for any role, 100% attempt auditing with reason codes, `Tidak Utuh` detection upon direct DB modification, daily Auditor checkpoints used in verification, rejected photo discard + post-retention deletion preserving `photo_hash`.
3. **Corrections & Roles:** Independent approver enforcement, `Susulan` eligibility/3-day/single-use checks, immutable history on site transfer, mandatory Supervisor confirmation before first attendance (`MASTER-05`), blocking removal below minimum active HR Admin (2) or Auditor (1) thresholds.
4. **Configuration & Multi-Installation:** Impossibility of disabling Class C controls, Safe Bounds rejection & logging, dual-HR approval for Class B loosening, startup invalid-config fallback, Safe Mode activation on Compliance Self-Check failure, dual-company core parity, anti-downgrade rejection.
5. **Usability:** Responsive mobile and desktop attendance and history workflows within ≤4 main steps.

---

## 10. Known Limitations and Residual Risks (`PRD §15`)

The product explicitly acknowledges—and does **not** overclaim immunity against—the following residual risks:
- Voluntary sharing of PINs and registered devices (mitigated by selfies, device binding, `ANOMALI-01`, `FOTO-07`).
- OS-level GPS spoofing/mock-location providers on rooted/modified devices (web APIs cannot detect mock flags; mitigated by `ANOMALI-06`, `ANOMALI-10`, future native app deferred).
- Web camera source forging via virtual webcams or modified clients (web platforms can restrict UI to `getUserMedia`, not cryptographically attest physical sensors; mitigated by `ANOMALI-07`, `FOTO-07`).
- Collusion between Site Supervisor and HR Admin, or phantom employee confirmation by colluding HR Admin + Supervisor (mitigated by independent Auditor, immutable logs, `MASTER-06`, `ANOMALI-08`, `ANOMALI-09`).
- Infrastructure/DBA root access bypassing app controls or altering both DB and code (mitigated—not prevented—by external daily checkpoints, `KONFIG-09`/`10`, signed build verification).
- Checkpoint loss, indoor GPS signal attenuation, out-of-band screenshots/printing, and unrecorded total-network-blackout attempts (`Susulan` strictly requires a server-logged attempt).

---

## 11. Open Business Decisions and Pre-Production Gates (`PRD §17` & Gap Register)

The following items remain **Pending Stakeholder / Legal / Operational Confirmation** and are tracked across `SRS.md` and `DOCUMENTATION_AUDIT.md`:

| Gate ID | Source | Pending Decision / Input | Target Owner |
|---|---|---|---|
| **OPEN-01** | `PRD v1.2` Header / Master Prompt §2 | Formal stakeholder sign-off confirming `PRD_Absensi_OS_v1.2.md` supersedes Master Prompt v1.0 baseline rules. | Project Sponsor / Product Owner |
| **OPEN-02** | `PRD §17.1`, `§12.2` | Legal counsel confirmation of retention durations (photos default 12m, records/audit logs default 5y) under UU No. 27 Tahun 2022 (UU PDP). | Legal Counsel |
| **OPEN-03** | `PRD §17.2` | Production site manifest: exact site names, center coordinates, radii, timezones, and shift schedules. | Operations Team |
| **OPEN-04** | `PRD §17.3–17.4` | Organizational appointments: ≥2 HR Admins, ≥1 independent Auditor (2 recommended), ≥1 Site Supervisor per site, and Installer. | HR / Management |
| **OPEN-05** | `KONFIG-11`, `MASTER-05` (`GAP-02`) | Confirm whether initial employees loaded during Installer bootstrap start in `Menunggu Konfirmasi` (recommended) or `Aktif`. | Product Owner / Security |
| **OPEN-06** | `§6.1`, `MASTER-05`, `FOTO-07` (`GAP-03`) | Confirm escalating `MASTER-05` and `FOTO-07` to HR Admin/another Supervisor when the attendance subject is the site's sole `Employee + Supervisor`. | Product Owner / Audit |
| **OPEN-07** | `AUTH-12`, `AUTH-13` (`GAP-10`) | Confirm hashed recovery backup codes and role-segregated TOTP re-enrollment policy for lost authenticator devices. | Security / Product Owner |
| **OPEN-08** | `VALID-05`, `Appendix B` (`GAP-12`, `GAP-14`) | Confirm retaining literal `VALID-05` post-midnight check-in date rule and `TIDAK-ADA-SESI-TERBUKA` Susulan exclusion (handled via `Koreksi`), or issue policy amendment. | Product Owner / Operations |
| **OPEN-09** | `§12.4`, `§17.5` (`GAP-28`) | Confirm baseline capacity target of **200 attendance submissions/minute** per installation (P95 Stage 2 ≤ 5 s). | Engineering / Operations |
