# UI/UX Specification (`UI_UX_SPECIFICATION.md`)

**Authoritative Owner:** Sitemap, Routes, Layouts, Components, Indonesian Copy Tokens, Design System, and Interaction Behavior  
**Cross-References:** [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md), [`API_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/API_SPECIFICATION.md), [`ERROR_HANDLING.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ERROR_HANDLING.md)

*Note: All UI navigation guards and button states mirror server permissions strictly for UX clarity and never substitute for backend authorization (`VALID-06`, `C10`).*

---

## 1. Design Principles and Language Policy (`PRD §12.5–§12.6`)

- **Language:** Standard, clear Indonesian across all labels, messages, and dialogs (Class A theme/label overrides via `settings_versions.class_a_json`, `RIWAYAT-07`).
- **4-Step Attendance Ceiling (`NFR-004`):** Normal employee check-in/out completes in at most **4 steps**:
  1. **Langkah 1 — Identitas & PIN** (`/masuk` → Employee ID + PIN entry, no name picker per `AUTH-02`).
  2. **Langkah 2 — Status & Validasi Lokasi** (`/absen` → shows status `ABSEN-03`, triggers Stage 1 GPS `LOKASI-01` upon tapping `Absen Masuk`/`Absen Pulang`).
  3. **Langkah 3 — Ambil Foto Kamera** (`/absen` → live `getUserMedia` camera preview + Stage 2 capture & fresh GPS).
  4. **Langkah 4 — Konfirmasi Tersimpan** (`/absen` → confirmation card `ABSEN-05`, session already closed `AUTH-14`).
- **Responsive Mobile-First Layout:** Supports `360px` smartphones (portrait touch usage) to `1440px+` desktops (`NFR-005`). History tables switch automatically to stacked cards `<768px` or smooth horizontal scroll with sticky identity columns.
- **Accessibility:** WCAG 2.1 AA contrast (`>= 4.5:1`), primary attendance CTA buttons `>= 56px` height (`min 48x48px` touch targets), keyboard focus rings, `aria-live="polite"` status/error announcements, and screen-reader labels.

---

## 2. Design Tokens

| Token Group | Token Name | Value | Usage |
|---|---|---|---|
| **Colors — Brand** | `--color-primary` | `#0F4C81` *(Class A overridable)* | Primary CTAs, active nav |
| **Colors — Semantic** | `--color-success` / `--color-warning` / `--color-danger` / `--color-info` | `#15803D` / `#B45309` / `#B91C1C` / `#0369A1` | `Lengkap`, `Belum Pulang`/`Flag`, `Tidak Lengkap`/`Error`, `Susulan`/`Info` |
| **Colors — Surface** | `--bg-canvas` / `--bg-card` / `--border-subtle` | `#F8FAFC` / `#FFFFFF` / `#E2E8F0` | Page background, cards, table borders |
| **Typography** | `--font-sans` / `--font-mono` | `'Inter', system-ui, sans-serif` / `'JetBrains Mono', monospace` | UI text; monospace for timestamps, IDs, hashes, GPS coords |
| **Type Scale** | `--text-h1` / `--text-h2` / `--text-body` / `--text-sm` | `1.5rem` / `1.125rem` / `1rem` (`16px` base) / `0.875rem` | Prevents iOS Safari zoom on input focus (`>=16px` inputs) |
| **Spacing** | `--space-1..8` | `4px, 8px, 12px, 16px, 24px, 32px, 48px` | Consistent card padding (`16px` mobile / `24px` desktop) |
| **Radii** | `--radius-md` / `--radius-lg` | `8px` / `12px` | Inputs, buttons, modal cards |

---

## 3. Sitemap, Route Hierarchy, and Role Visibility

```mermaid
flowchart TD
    ROOT["/ (Redirect by Role/Auth)"] --> SETUP["/persiapan-awal (One-Time Installer KONFIG-11)"]
    ROOT --> EMP_LOGIN["/masuk (Employee ID + PIN)"]
    ROOT --> STAFF_LOGIN["/staf/masuk (Username + Password + TOTP)"]
    STAFF_LOGIN --> RESET["/staf/reset-sandi (Auditor Email Reset AUTH-13)"]

    EMP_LOGIN --> ABSEN["/absen (4-Step Attendance + Forced PIN Change + Privacy Modal)"]
    ABSEN --> RIWAYAT["/riwayat (Personal History + Rejected Attempts)"]
    ABSEN --> KOREKSI["/koreksi (Submit & View Requests)"]
    ABSEN --> PERANGKAT["/perangkat (Own Registered Devices)"]

    STAFF_LOGIN --> SUP_DASH["/supervisor/dasbor (Site Summary & Queues)"]
    SUP_DASH --> SUP_CONF["/supervisor/konfirmasi-karyawan (MASTER-05 + Initial PIN)"]
    SUP_DASH --> SUP_FOTO["/supervisor/tinjauan-foto (FOTO-07 Weekly 5% Review)"]
    SUP_DASH --> ANOMALI["/anomali (Anomaly Flag Review Queue)"]
    SUP_DASH --> REKAP["/rekap (Monthly Period Recap & CSV Export)"]
    SUP_DASH --> KOREKSI
    SUP_DASH --> PERANGKAT

    STAFF_LOGIN --> HR_MASTER["/hr/master/* (Employees, Sites, Shifts, Assignments, Staff, Periods)"]
    HR_MASTER --> HR_CFG["/hr/pengaturan (Class A/B Config, Dual Approvals, Dev Access)"]
    HR_MASTER --> REKAP
    HR_MASTER --> ANOMALI
    HR_MASTER --> KOREKSI
    HR_MASTER --> PERANGKAT

    STAFF_LOGIN --> AUD_INT["/auditor/integritas (Hash Verification, Checkpoints, Compliance Status)"]
    AUD_INT --> AUD_LOG["/auditor/audit-log (Audit Explorer & Export)"]
    AUD_INT --> AUD_REP["/auditor/laporan-mingguan (MASTER-06 Review)"]
    AUD_INT --> REKAP
    AUD_INT --> ANOMALI

    EMP_LOGIN -.-> NOTIF["/notifikasi (In-App Notification Center)"]
    STAFF_LOGIN -.-> NOTIF
```

### Route Access Matrix

| Route | Allowed Roles | Navigation Shell | Core SRS Refs |
|---|---|---|---|
| `/persiapan-awal` | Unauthenticated w/ `setup_token` (404/410 post-setup) | Minimal wizard | `KONFIG-11` |
| `/masuk`, `/staf/masuk`, `/staf/reset-sandi` | Unauthenticated | Centered auth card | `AUTH-02`, `AUTH-12`, `AUTH-13` |
| `/staf/keamanan` | `SITE_SUPERVISOR`, `HR_ADMIN`, `AUDITOR` | Staff header / settings | `AUTH-12`, `SYS-002` (TOTP enrollment & recovery codes) |
| `/absen` | `EMPLOYEE` (incl. dual-role Supervisor PIN mode) | Focused attendance layout | `ABSEN-01..10`, `FOTO-01..08`, `AUTH-07/08` |
| `/riwayat` | `EMPLOYEE` (personal); `SITE_SUPERVISOR`, `HR_ADMIN`, `AUDITOR` (scoped) | Role sidebar / bottom nav | `RIWAYAT-01..14` |
| `/koreksi` | `EMPLOYEE`, `SITE_SUPERVISOR`, `HR_ADMIN` (approve/reject only), `AUDITOR` (read-only) | Role sidebar / bottom nav | `KOREKSI-01..14` |
| `/perangkat` | `EMPLOYEE` (read self), `SITE_SUPERVISOR` (approve/revoke site), `HR_ADMIN` | Role sidebar | `AUTH-09..11` |
| `/supervisor/dasbor`, `/supervisor/konfirmasi-karyawan`, `/supervisor/tinjauan-foto` | `SITE_SUPERVISOR` | Supervisor sidebar | `MASTER-05`, `AUTH-08`, `FOTO-07` |
| `/anomali`, `/rekap` | `SITE_SUPERVISOR` (site), `HR_ADMIN`, `AUDITOR` (read-only) | Staff sidebar | `ANOMALI-01..10`, `RIWAYAT-11..13` |
| `/hr/master/*`, `/hr/pengaturan` | `HR_ADMIN` *(read-only view of settings/checksum for Auditor via `/auditor/integritas`)* | HR sidebar | `MASTER-01..10`, `KONFIG-04..14` |
| `/auditor/integritas`, `/auditor/audit-log`, `/auditor/laporan-mingguan` | `AUDITOR` *(audit log & config history also readable by `HR_ADMIN`)* | Auditor sidebar | `INTEGRITAS-04/07/09`, `AUDIT-04/06`, `MASTER-06`, `KONFIG-09` |
| `/notifikasi` | All authenticated users (scoped to self) | Header bell drawer + page | `NOTIF-01` |

---

## 4. Component Inventory and Key Screen Specifications

| Component | Responsibility | Behavior & Constraints |
|---|---|---|
| `SafeModeBanner` | Displays global warning banner when `safe_mode_active = true` | `"Sistem dalam Mode Aman — absensi dinonaktifkan sementara untuk pemeriksaan keamanan."` (`KONFIG-10`) |
| `EmployeePinLoginForm` | Collects `employee_code` + masked numeric `pin` (`inputmode="numeric"`) | Never renders employee dropdown (`AUTH-02`); renders identical `"ID atau PIN tidak sesuai."` on invalid input (`AUTH-03`) or unlock timestamp on `AKUN-TERKUNCI`. |
| `ForcedPinChangeModal` | Blocking modal on `must_change_pin = true` (`PIN_CHANGE_ONLY`) | Enforces length (`6–10`) & anti-pattern feedback before allowing any attendance (`AUTH-07`, `08`, `SYS-001`). |
| `PrivacyConsentModal` | Blocking modal on outdated `privacy_notice_version` | Displays Class A text mentioning GPS & camera recording with mandatory `"Saya Mengerti dan Setuju"` checkbox (`FOTO-08`). |
| `LiveCameraCapture` | Opens `getUserMedia({ video: { facingMode: 'user' } })` video preview + capture button | **No `<input type="file">`** (`FOTO-02`); overlays framing guide; compresses canvas output to JPEG (`≤350 KB`); shows `"Aktifkan izin kamera"` recovery steps if denied (`FOTO-03`). |
| `GeolocationGate` | Wraps `getCurrentPosition` (`enableHighAccuracy: true, timeout: 30000, maximumAge: 0`) | Shows non-blocking spinner up to 30 s; maps errors strictly to `LOKASI-IZIN-DITOLAK` or `LOKASI-GPS-NONAKTIF` (`LOKASI-03`). |
| `AttendanceActionPanel` | Displays status card (`ABSEN-03`) + large `Absen Masuk` / `Absen Pulang` CTAs (`ABSEN-01`, `04`) | Disables clicked CTA immediately during Stage 1/2 flight; shows `201` confirmation card (`ABSEN-05`) even after session terminates (`AUTH-14`). |
| `SessionHistoryTable` | Filter bar (`Tanggal Sesi` range ≤366d, `Site`, `"Atur Ulang"` button), summary cards (`Hadir`, `Sudah Pulang`, `Belum Pulang` with helper note `GAP-16`), 50-row paginated table/mobile cards, Photo viewer modal | Strictly labels `Berlangsung` as `"Belum Pulang"` and `Tidak Lengkap` as `"Tidak Lengkap"` (`RIWAYAT-07`); deleted photos display `"Foto telah dihapus sesuai kebijakan retensi"` (`FOTO-06`); CSV button hidden for Employee (`RIWAYAT-11`). |
| `OneTimeSecretDialog` | Displays initial/reset PIN (`AUTH-07/08`) or TOTP recovery codes (`SYS-002`) once | Explicit warning `"Catat sekarang. Kode hanya ditampilkan satu kali."` with copy button and confirmation close. |
| `DualApprovalConfirmDialog` | Used for `KOREKSI-06` (`approver_statement` + `verification_source`), `MASTER-05` face-to-face attestation, `AUTH-10` device swap picker, and `KONFIG-07` Class B loosening | Disables confirm button until mandatory reason length (`≥10` or `≥20` chars) and verification checkbox/source validate. |
| `IntegrityStatusPanel` | Displays `Utuh` / `Tidak Utuh (+ seq)` / `Tidak Dapat Diverifikasi`, checkpoint calendar highlighting missed days (`INTEGRITAS-07`), `KONFIG-09` checksum/Locked Level, and `Verifikasi Sekarang` button | Triggers `POST /integrity/verify` (`INTEGRITAS-04`) and renders Restore Incident acknowledgment modal (`INTEGRITAS-09`). |

---

## 5. UI State Specifications (Loading, Empty, Error, Confirmation)

- **Loading States:** Skeleton placeholders for tables/cards; explicit progress messages during attendance (`"Membaca lokasi GPS (maks. 30 detik)..."` → `"Mengunggah foto & menyimpan absensi..."`). Submit buttons show spinner + disable double-clicks (`ABSEN-04`).
- **Empty States (`RIWAYAT-09`):** Friendly Indonesian messages with contextual reset action (e.g., `"Belum ada data absensi pada rentang filter ini."` + `"Atur Ulang Filter"`).
- **Error States (`VALID-08`):** High-contrast inline alert card rendering exact `ERROR_HANDLING.md` Indonesian message and next step (e.g., `"Anda berada di luar area site."` + `"Ajukan Absensi Susulan"` shortcut on eligible `Berhak Susulan = Ya` rejections!).
- **Success States:** Toast/banner confirmations on approvals, master updates, and exports; full-card confirmation with event reference ID on Stage 2 completion (`ABSEN-05`).
- **Confirmation Dialogs:** Irreversible actions (`MASTER-10` `"Kunci Periode"`, `AUTH-11` `"Cabut Perangkat"`, `MASTER-04` `"Nonaktifkan Karyawan"`, `KOREKSI-06` `"Setujui Koreksi/Susulan"`) require explicit two-step modal confirmation summarizing target & impact.
