# Error Handling and Rejection Catalog (`ERROR_HANDLING.md`)

**Authoritative Owner:** Standard Error Envelope, Rejection Codes (`PRD Appendix B`), HTTP Mapping, and Safe Logging Rules  
**Cross-References:** [`DATA_DICTIONARY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATA_DICTIONARY.md), [`API_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/API_SPECIFICATION.md)

---

## 1. Standard API Error Envelope

Every non-2xx HTTP response returns `application/json` conforming to one canonical structure:

```json
{
  "error": {
    "code": "LOKASI-LUAR-RADIUS",
    "message": "Anda berada di luar area site.",
    "eligible_for_makeup": true,
    "audit_reference_id": "9f6b4b38-8d2e-4f5a-b310-1a2b3c4d5e6f",
    "details": {
      "distance_m": 184.2,
      "allowed_radius_m": 100
    }
  }
}
```

- `code`: Canonical machine code (`Appendix B` or standard platform code).
- `message`: User-facing Indonesian guidance (`VALID-08`, `§12.5`) stating what happened and the next step.
- `eligible_for_makeup`: Boolean present on attendance rejections matching `Appendix B` (`Berhak Susulan`).
- `audit_reference_id`: Present when logged to `audit_logs` (`RIWAYAT-14` reference).
- `details`: Safe diagnostic fields only; **never** includes stack traces, SQL errors, PINs, passwords, tokens, or internal paths.

---

## 2. Authoritative Attendance & Auth Rejection Catalog (`PRD Appendix B`)

All 16 canonical codes are preserved verbatim from `PRD_Absensi_OS_v1.2.md`:

| Canonical Code | HTTP Status | Canonical Meaning | Indonesian User Message | `Berhak Susulan` |
|---|---|---|---|---|
| `IDENTITAS-GAGAL` | `401` | Nonexistent Employee ID, wrong PIN, wrong username/password, or inactive/unconfirmed account (`AUTH-03`) | `"ID atau PIN tidak sesuai."` *(or `"Nama pengguna atau kata sandi tidak sesuai."` for staff portal)* | `false` (`Tidak`) |
| `AKUN-TERKUNCI` | `423` | Temporary lockout OR permanent lock awaiting HR Admin reset (`AUTH-04`, `GAP-07`) | Temporary: `"Akun terkunci. Coba lagi pukul {HH:MM} {ZONE}."`<br>Admin-reset lock: `"Akun terkunci karena percobaan berlebih. Hubungi Admin HR untuk reset PIN."` | `false` (`Tidak`) |
| `PERANGKAT-DIBATASI` | `429` | Per-device (`10/15m`) or per-IP (`30/15m`) PIN failure rate limit exceeded (`AUTH-05`) | `"Terlalu banyak percobaan. Coba lagi nanti."` | `false` (`Tidak`) |
| `PERANGKAT-BELUM-TERDAFTAR` | `403` | Valid PIN on unregistered/revoked browser (`AUTH-09`, `10`); creates `PENDING` device request | `"Perangkat belum terdaftar. Permintaan dikirim ke Supervisor."` | `false` (`Tidak`) |
| `PERANGKAT-TERIKAT-LAIN` | `403` | Browser carries active device token belonging to a different employee (`AUTH-09`) | `"Perangkat ini milik pengguna lain."` | `false` (`Tidak`) |
| `SESI-TERBUKA-ADA` | `409` | Check-in attempted while open `<16h` session exists (`VALID-01`) | `"Anda masih memiliki sesi berlangsung. Lakukan Absen Pulang."` | `false` (`Tidak`) |
| `SUDAH-MASUK-TANGGAL-INI` | `409` | Second check-in attempted on same `Tanggal Sesi` (`VALID-02`) | `"Anda sudah absen masuk hari ini."` | `false` (`Tidak`) |
| `TIDAK-ADA-SESI-TERBUKA` | `409` | Check-out attempted with no open `Berlangsung` session (`VALID-03`, `04`) | `"Tidak ada Absen Masuk yang terbuka. Ajukan Koreksi jika perlu."` | `false` (`Tidak`) |
| `LOKASI-IZIN-DITOLAK` | `422` | Browser geolocation permission denied (`LOKASI-03`) | `"Izinkan akses lokasi lalu coba lagi."` | `true` (`Ya`) |
| `LOKASI-GPS-NONAKTIF` | `422` | GPS disabled, failed, or timed out `>30s` (`LOKASI-03`) | `"Aktifkan GPS lalu coba lagi."` | `true` (`Ya`) |
| `LOKASI-AKURASI` | `422` | Reported GPS accuracy exceeds configured threshold (`20–50m` & `<= radius`, `LOKASI-03`) | `"Sinyal lokasi kurang akurat. Pindah ke area terbuka."` | `true` (`Ya`) |
| `LOKASI-LUAR-RADIUS` | `422` | Haversine distance exceeds site radius (`50–300m`, `LOKASI-03`) | `"Anda berada di luar area site."` | `true` (`Ya`) |
| `FOTO-GAGAL` | `422` | Missing, empty, corrupt, or non-camera-spec selfie payload (`FOTO-03`) | `"Foto wajib diambil dari kamera."` | `true` (`Ya`) |
| `TOKEN-TIDAK-VALID` | `400` | `Token Absen` expired (`1–3m`), unknown, or already consumed (`ABSEN-07`) | `"Waktu habis. Silakan ulangi absen."` | `true` (`Ya`) |
| `SISTEM-GALAT` | `500` | Atomic transaction failure or unexpected server fault (`ABSEN-10`) | `"Terjadi gangguan. Silakan coba lagi."` | `true` (`Ya`) |
| `SISTEM-MODE-AMAN` | `503` | Compliance Self-Check failure triggered Safe Mode (`KONFIG-10`) | `"Sistem sedang dalam pemeriksaan keamanan."` | `true` (`Ya`) |

---

## 3. Platform & Domain Validation Codes

| Code | HTTP | Usage |
|---|---|---|
| `VALIDATION_ERROR` | `400` | Zod schema failure, weak PIN pattern (`AUTH-01`), common password (`AUTH-12`), reason length `<10`/`<20`, `KOREKSI-04` rule violation, `>366` day range (`RIWAYAT-02`). |
| `UNAUTHORIZED` | `401` | Missing, expired, or revoked session cookie (`AUTH-14`). |
| `FORBIDDEN` | `403` | RBAC role violation, unassigned site access, self-approval attempt (`KOREKSI-06`), `PIN_CHANGE_ONLY` restriction (`SYS-001`), privacy notice consent required (`FOTO-08`). |
| `RESOURCE_NOT_FOUND` | `404` | Missing entity ID or permanently closed `/setup` endpoints (`KONFIG-11`). |
| `CONFLICT` | `409` | Duplicate active correction request (`GAP-14`), duplicate `Susulan` on same audit entry (`KOREKSI-09b`), overlapping temporary assignment (`MASTER-03`), minimum role count violation (`MASTER-09`), locked period modification (`MASTER-10`). |
| `RETENTION_DELETED` | `410` | Photo file deleted past retention (`FOTO-06`); UI displays `"Foto telah dihapus sesuai kebijakan retensi"`. |

---

## 4. Operational Logging and Fail-Closed Rules (`AUDIT-07`, `AUDIT-08`)

- **Pino Redaction:** `pino` logger permanently redacts `req.headers.cookie`, `req.headers.authorization`, `*.pin`, `*.password`, `*.newPin`, `*.oldPin`, `*.totpCode`, `*.recoveryCode`, and `*.token`.
- **Fail-Closed Guarantee:** Domain mutations never catch and swallow `audit_logs` insert failures (`AUDIT-07`). On Stage 2 DB rollback (`ABSEN-10`), the outer handler opens a separate minimal transaction solely to record `SISTEM-GALAT` (`Berhak Susulan = Ya`) if the DB remains reachable, discarding the temporary photo blob in `finally {}`.
