# Data Dictionary (`DATA_DICTIONARY.md`)

**Authoritative Owner:** Canonical Domain Terminology, Enums, Statuses, Rejection Codes, and Configuration Parameters  
**Cross-References:** [`PRD.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/PRD.md), [`DATABASE_SCHEMA.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATABASE_SCHEMA.md), [`API_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/API_SPECIFICATION.md)

---

## 1. Domain Terminology (`PRD §5`)

| Term | Indonesian Source Term | Canonical Definition |
|---|---|---|
| **Installation** | `Instalasi` | One isolated deployed instance of the application serving one company (`KONFIG-02`). |
| **Effective Site** | `Site Penempatan Efektif` | Site where an employee is authorized to check in at a given instant: active temporary assignment if present, otherwise permanent site (`MASTER-03`). |
| **Attendance Event** | `Kejadian Absensi` | Immutable append-only row (`CHECK_IN`, `CHECK_OUT`, `CORRECTION`, `MAKEUP`) storing snapshotted employee & site metadata (`§7.4`). |
| **Work Session** | `Sesi Kerja` | Derived pairing of one `CHECK_IN` (or check-in `MAKEUP`) and optional paired `CHECK_OUT` plus any approved `CORRECTION` events (`§7.5`, `INTEGRITAS-06`). |
| **Session Date** | `Tanggal Sesi` | Calendar date of `effective_checkin_at` in the check-in event's snapshotted site timezone (`VALID-05`). |
| **Registered Device** | `Perangkat Terdaftar` | Browser instance bound to 1 employee via an `HttpOnly` CSPRNG cookie (`AUTH-09`). |
| **Attendance Token** | `Token Absen` | Short-lived single-use server token issued after Stage 1 validation, consumed atomically in Stage 2 (`ABSEN-07`). |
| **Reporting Period** | `Periode Rekap` | Calendar month (`YYYY-MM`) grouped by `Tanggal Sesi`; lock readiness evaluated in installation reporting timezone (`A.1`, `MASTER-10`). |
| **Adjustment** | `Penyesuaian` | Approved `CORRECTION` or `MAKEUP` touching a `LOCKED` period, reported in the active open period without altering locked totals (`KOREKSI-13`). |
| **Safe Mode** | `Mode Aman` | Protective state triggered by failed `KONFIG-10` compliance check rejecting attendance (`SISTEM-MODE-AMAN`) while preserving read access. |

---

## 2. Canonical Enumerations

| Enum Name | Canonical Code Values | Indonesian UI Mapping | Authoritative Source |
|---|---|---|---|
| `user_role` | `EMPLOYEE`, `SITE_SUPERVISOR`, `HR_ADMIN`, `AUDITOR` | `Karyawan`, `Supervisor Site`, `Admin HR`, `Auditor` | `PRD §6.1` |
| `user_account_status` | `ACTIVE`, `INACTIVE` | `Aktif`, `Nonaktif` | `PRD §7.1` |
| `employee_status` | `PENDING_CONFIRMATION`, `ACTIVE`, `INACTIVE` | `Menunggu Konfirmasi`, `Aktif`, `Nonaktif` | `PRD §7.1`, `MASTER-05` |
| `device_status` | `ACTIVE`, `REVOKED` | `Aktif`, `Dicabut` | `PRD §7.3` |
| `device_request_status` | `PENDING`, `APPROVED`, `REJECTED` | `Menunggu`, `Disetujui`, `Ditolak` | `AUTH-10` |
| `session_auth_context` | `EMPLOYEE_ATTENDANCE`, `EMPLOYEE_PORTAL`, `STAFF_PORTAL`, `PIN_CHANGE_ONLY` | Internal auth scope | `AUTH-14`, `SYS-001` |
| `attendance_event_type` | `CHECK_IN`, `CHECK_OUT`, `CORRECTION`, `MAKEUP` | `Masuk`, `Pulang`, `Koreksi`, `Susulan` | `PRD §7.4` |
| `session_status` (derived) | `IN_PROGRESS`, `COMPLETE`, `INCOMPLETE` | `"Belum Pulang"` (`IN_PROGRESS`), `"Lengkap"`, `"Tidak Lengkap"` | `PRD §7.5`, `RIWAYAT-07` |
| `session_label` (derived) | `CORRECTED`, `MAKEUP`, `FLAGGED` | `Dikoreksi`, `Susulan`, `Ditandai` | `PRD §7.5` |
| `photo_status` | `STORED`, `RETENTION_DELETED` | `Tersimpan`, `"Foto telah dihapus sesuai kebijakan retensi"` | `PRD §7.6`, `FOTO-06` |
| `photo_sample_status` | `PENDING`, `MATCH`, `MISMATCH` | `Menunggu`, `Sesuai`, `Tidak Sesuai` | `FOTO-07` |
| `request_type` | `CORRECTION`, `MAKEUP` | `Koreksi`, `Absensi Susulan` | `PRD §9.7` |
| `request_status` | `PENDING`, `APPROVED`, `REJECTED`, `CANCELED` | `Menunggu`, `Disetujui`, `Ditolak`, `Dibatalkan` | `PRD §7.7` |
| `assignment_type` | `PERMANENT`, `TEMPORARY` | `Pindah Tetap`, `Sementara` | `PRD §7.11` |
| `period_status` | `OPEN`, `LOCKED` | `Terbuka`, `Terkunci` | `PRD §7.12` |
| `anomaly_type` | `MULTI_EMPLOYEE_DEVICE`, `SHORT_SESSION`, `OUTSIDE_SHIFT_WINDOW`, `PHOTO_SAMPLE_MISMATCH`, `IDENTICAL_GPS_STREAK`, `LOW_GPS_ACCURACY_VALUE`, `DUPLICATE_PHOTO_HASH`, `INACTIVE_EMPLOYEE_14D`, `EXCESSIVE_REQUESTS`, `SUPERVISOR_100_APPROVAL`, `REPEATED_LOCATION_REJECTIONS` | Mapped per `ANOMALI-01..10` | `PRD §9.8` |
| `anomaly_review_status` | `OPEN`, `REVIEWED_NORMAL`, `REVIEWED_ACTION_NEEDED` | `Terbuka`, `Ditinjau - Wajar`, `Ditinjau - Perlu Tindak Lanjut` | `ANOMALI-05` |
| `audit_outcome` | `SUCCESS`, `FAILED`, `REJECTED` | `Berhasil`, `Gagal`, `Ditolak` | `PRD §7.9` |
| `integrity_status` | `INTACT`, `CORRUPTED`, `UNVERIFIABLE` | `Utuh`, `Tidak Utuh`, `Tidak Dapat Diverifikasi` | `INTEGRITAS-04` |
| `setting_class` | `CLASS_A`, `CLASS_B` *(Class C has no DB keys)* | `Kelas A`, `Kelas B` | `KONFIG-03`, `Appendix A` |
| `governance_request_type` | `CLASS_B_LOOSENING`, `SITE_COORDINATES`, `SITE_RADIUS_LOOSENING`, `HR_ADMIN_LIFECYCLE`, `AUDITOR_LIFECYCLE`, `DEVELOPER_ACCESS` | Dual-HR approval categories | `KONFIG-07`, `14`, `LOKASI-06`, `MASTER-07`, `08` |

---

## 3. Canonical Class B Bounded Parameters (`PRD Appendix A.2`)

All 31 Class B keys are stored in `settings_versions.config_json` and validated server-side (`KONFIG-04`, `06`). **Tightening** (`Arah Ketat`) requires 1 HR Admin; **Loosening** or **Two-Way** changes require 2nd HR Admin approval (`KONFIG-07`).

| Config Key | Indonesian Name | Default | Safe Bounds | Strict Direction | PRD Ref |
|---|---|---|---|---|---|
| `site_default_radius_m` | Radius site bawaan *(site override `sites.radius_m` also bounded 50–300)* | `100` | `50–300` m | Decrease (`Turun`) | `LOKASI-06` |
| `gps_accuracy_threshold_m` | Ambang akurasi GPS | `50` | `20–50` m (`<= site.radius_m`) | Decrease (`Turun`) | `LOKASI-03` |
| `pin_length` | Panjang PIN | `6` | `6–10` digits | Increase (`Naik`) | `AUTH-01` |
| `pin_lockout_threshold` | Ambang penguncian PIN | `5` | `3–5` attempts | Decrease (`Turun`) | `AUTH-04` |
| `pin_lockout_duration_min` | Durasi penguncian PIN | `15` | `15–60` min | Increase (`Naik`) | `AUTH-04` |
| `pin_lockouts_24h_before_hr_reset` | Penguncian beruntun / 24 jam | `3` | `2–3` lockouts | Decrease (`Turun`) | `AUTH-04` |
| `rate_limit_wrong_pin_per_device_15m` | PIN salah / perangkat / 15 menit | `10` | `5–10` attempts | Decrease (`Turun`) | `AUTH-05` |
| `rate_limit_wrong_pin_per_ip_15m` | PIN salah / IP / 15 menit | `30` | `15–30` attempts | Decrease (`Turun`) | `AUTH-05` |
| `max_registered_devices_per_employee` | Perangkat terdaftar / karyawan | `2` | `1–3` devices | Decrease (`Turun`) | `AUTH-09` |
| `supervisor_totp_required` | TOTP wajib untuk Supervisor | `false` | `false` / `true` | `true` (`Ya`) | `AUTH-12` |
| `employee_session_idle_min` | Idle sesi karyawan | `5` | `1–5` min | Decrease (`Turun`) | `AUTH-14` |
| `staff_session_idle_min` | Idle sesi peran lain | `15` | `5–15` min | Decrease (`Turun`) | `AUTH-14` |
| `staff_session_absolute_hours` | Batas mutlak sesi peran lain | `8` | `1–8` hours | Decrease (`Turun`) | `AUTH-14` |
| `attendance_token_ttl_min` | Masa berlaku Token Absen | `3` | `1–3` min | Decrease (`Turun`) | `ABSEN-07` |
| `work_session_max_hours` | Batas sesi kerja | `16` | `8–16` h (`>= longest_shift + 2h`) | Decrease (`Turun`) | `VALID-04` |
| `anomaly_device_multi_employee_count` | Ambang perangkat banyak karyawan | `3` | `2–3` employees | Decrease (`Turun`) | `ANOMALI-01` |
| `anomaly_short_session_min_minutes` | Durasi sesi minimal sebelum flag | `30` | `30–120` min | Increase (`Naik`) | `ANOMALI-02` |
| `anomaly_shift_window_tolerance_hours` | Toleransi jendela shift | `3` | `1–3` hours | Decrease (`Turun`) | `ANOMALI-03` |
| `anomaly_identical_gps_days` | Hari berturut koordinat identik | `3` | `2–3` days | Decrease (`Turun`) | `ANOMALI-06` |
| `anomaly_inactive_days` | Hari tanpa sesi sebelum flag | `14` | `7–14` days | Decrease (`Turun`) | `ANOMALI-08` |
| `anomaly_monthly_request_limit` | Permintaan / bulan sebelum flag | `3` | `1–3` requests | Decrease (`Turun`) | `ANOMALI-09` |
| `anomaly_unreviewed_highlight_days` | Batas tinjau flag sebelum disorot | `7` | `1–7` days | Decrease (`Turun`) | `ANOMALI-05` |
| `photo_sample_weekly_percent` | Sampel tinjauan foto / minggu | `5` | `5–100` % | Increase (`Naik`) | `FOTO-07` |
| `correction_deadline_days` | Batas pengajuan Koreksi | `30` | `7–30` days | Decrease (`Turun`) | `KOREKSI-08` |
| `makeup_deadline_days` | Batas pengajuan Susulan | `3` | `1–3` days | Decrease (`Turun`) | `KOREKSI-08` |
| `supervisor_approval_window_days` | Batas penyetuju Supervisor | `7` | `1–7` days | Decrease (`Turun`) | `KOREKSI-07` |
| `request_escalation_days` | Waktu eskalasi persetujuan | `3` | `1–3` days | Decrease (`Turun`) | `KOREKSI-11` |
| `temporary_assignment_max_days` | Penugasan sementara maksimal | `30` | `1–30` days | Decrease (`Turun`) | `MASTER-03` |
| `photo_retention_months` | Retensi foto | `12` | `12–36` months | Two-way (`Dua arah`) | `FOTO-06` |
| `records_and_audit_retention_years` | Retensi catatan & audit log | `5` | `5–10` years | Two-way (`Dua arah`) | `PRD §12.2` |
| `backup_retention_days` | Retensi cadangan | `30` | `30–90` days | Increase (`Naik`) | `PRD §12.3` |

---

## 4. Class A Keys (`PRD Appendix A.1`) and Class C Rules (`PRD Appendix A.3`)

- **Class A Keys (`settings_versions.class_a_json`):** `company_name`, `company_logo_url`, `brand_primary_color`, `ui_language` (default `"id"`), `employee_id_prefix` (default `"OS-"`), `reporting_timezone` (default `"Asia/Jakarta"`), `status_display_labels` (display override only, preserving `RIWAYAT-07` semantics), `export_columns_order` (must retain all 8 mandatory columns), `privacy_notice_text` (non-empty + location/photo disclosure) + `privacy_notice_version` (auto-incremented on change for `FOTO-08`), `optional_alert_emails`. *(Per-site timezone and shift lists reside in `sites` / `site_shifts`.)*
- **Class C Rules (`C1`–`C21`):** Zero configuration keys exist in code or DB; enforced continuously by domain logic, DB constraints, and [`ADR-004`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-004-compliance-self-check-and-safe-mode.md).
