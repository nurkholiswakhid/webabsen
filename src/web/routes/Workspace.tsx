import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../api/client";
import { useAuth } from "../auth";
import { neutralizeCsvFormula, reasonSchema } from "../utils";

function PageHeading({ title, note }: { title: string; note?: string }) {
  return (
    <header className="page-heading">
      <div>
        <p className="overline">Web Absen</p>
        <h1>{title}</h1>
        {note && <p className="page-note">{note}</p>}
      </div>
    </header>
  );
}

export function HistoryPage() {
  const { session } = useAuth();
  const [error, setError] = useState("");
  const [sessions, setSessions] = useState<
    Array<{
      session_date: string;
      status: "LENGKAP" | "BELUM_PULANG" | "TIDAK_LENGKAP";
      site_name: string;
      checkin: string;
      checkout?: string;
    }>
  >([]);

  useEffect(() => {
    if (session?.preview) {
      setSessions([
        {
          session_date: "2026-12-08",
          status: "BELUM_PULANG",
          site_name: "Site Pusat",
          checkin: "07:58",
        },
        {
          session_date: "2026-12-07",
          status: "LENGKAP",
          site_name: "Site Pusat",
          checkin: "08:02",
          checkout: "17:11",
        },
        {
          session_date: "2026-12-06",
          status: "TIDAK_LENGKAP",
          site_name: "Gudang Timur",
          checkin: "08:10",
        },
      ]);
      return;
    }
    void apiRequest<typeof sessions>(
      "/history/sessions?start_date=&end_date=&page=1",
    )
      .then(setSessions)
      .catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : "Riwayat gagal dimuat.",
        ),
      );
  }, [session?.preview]);

  return (
    <section>
      <PageHeading title="Riwayat absensi" note="Rentang maksimal 366 hari." />
      {error && (
        <div className="alert danger" role="alert">
          {error}
        </div>
      )}
      <div className="filter-bar">
        <label>
          Tanggal mulai
          <input type="date" />
        </label>
        <label>
          Tanggal selesai
          <input type="date" />
        </label>
        {session?.role !== "EMPLOYEE" && (
          <label>
            Site
            <select>
              <option>Semua site</option>
            </select>
          </label>
        )}
        <button className="secondary-button" type="button">
          Atur Ulang Filter
        </button>
        {session?.role !== "EMPLOYEE" && (
          <a className="primary-button" href="/api/v1/history/export.csv">
            Unduh CSV
          </a>
        )}
      </div>
      <div className="summary-grid">
        <article>
          <span>Hadir</span>
          <strong>{sessions.length}</strong>
        </article>
        <article>
          <span>Sudah Pulang</span>
          <strong>
            {sessions.filter((item) => item.status === "LENGKAP").length}
          </strong>
        </article>
        <article>
          <span>Belum Pulang</span>
          <strong>
            {sessions.filter((item) => item.status === "BELUM_PULANG").length}
          </strong>
        </article>
      </div>
      {sessions.length === 0 ? (
        <div className="empty-state">
          <strong>Belum ada data absensi pada rentang filter ini.</strong>
          <button className="secondary-button" type="button">
            Atur Ulang Filter
          </button>
        </div>
      ) : (
        <div className="table-shell">
          <table>
            <thead>
              <tr>
                <th>Tanggal Sesi</th>
                <th>Site</th>
                <th>Masuk</th>
                <th>Pulang</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((item) => (
                <tr key={item.session_date}>
                  <td data-label="Tanggal Sesi">{item.session_date}</td>
                  <td data-label="Site">
                    {neutralizeCsvFormula(item.site_name)}
                  </td>
                  <td data-label="Masuk">{item.checkin}</td>
                  <td data-label="Pulang">{item.checkout ?? "—"}</td>
                  <td data-label="Status">
                    <span
                      className={`status-label ${item.status.toLowerCase()}`}
                    >
                      {item.status === "BELUM_PULANG"
                        ? "Belum Pulang"
                        : item.status === "TIDAK_LENGKAP"
                          ? "Tidak Lengkap"
                          : "Lengkap"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function RequestsPage() {
  const { session } = useAuth();
  const [tab, setTab] = useState<"CORRECTION" | "MAKEUP">("CORRECTION");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [requests, setRequests] = useState<
    Array<{ id: string; type: string; status: string; reason: string }>
  >([]);

  useEffect(() => {
    if (session?.preview) {
      setRequests([
        {
          id: "REQ-001",
          type: "CORRECTION",
          status: "PENDING",
          reason: "Lupa menekan absen pulang",
        },
        {
          id: "REQ-002",
          type: "MAKEUP",
          status: "APPROVED",
          reason: "GPS tidak aktif saat absensi",
        },
      ]);
      return;
    }
    void apiRequest<typeof requests>("/requests")
      .then(setRequests)
      .catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : "Permintaan gagal dimuat.",
        ),
      );
  }, [session?.preview]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const result = reasonSchema(20).safeParse(reason);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Alasan tidak valid.");
      return;
    }
    if (session?.preview) {
      setRequests((items) => [
        {
          id: `REQ-${items.length + 1}`,
          type: tab,
          status: "PENDING",
          reason: result.data,
        },
        ...items,
      ]);
      setReason("");
      return;
    }
    try {
      await apiRequest(
        tab === "CORRECTION" ? "/requests/correction" : "/requests/makeup",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: result.data,
            session_checkin_event_id:
              tab === "CORRECTION" ? "pending-ui-selection" : undefined,
            source_audit_log_id:
              tab === "MAKEUP" ? "pending-ui-selection" : undefined,
          }),
        },
      );
      setReason("");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Permintaan gagal dikirim.",
      );
    }
  };

  const approve = async (id: string) => {
    if (session?.preview) {
      setRequests((items) =>
        items.map((item) =>
          item.id === id ? { ...item, status: "APPROVED" } : item,
        ),
      );
      return;
    }
    await apiRequest(`/requests/${id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        approver_statement: "Diverifikasi.",
        verification_source: "Catatan Supervisor",
      }),
    });
  };

  return (
    <section>
      <PageHeading title="Koreksi & Absensi Susulan" />
      {error && (
        <div className="alert danger" role="alert">
          {error}
        </div>
      )}
      {session?.role !== "AUDITOR" && session?.role !== "HR_ADMIN" && (
        <form className="request-form" onSubmit={submit}>
          <div className="segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "CORRECTION"}
              className={tab === "CORRECTION" ? "active" : ""}
              onClick={() => setTab("CORRECTION")}
            >
              Koreksi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "MAKEUP"}
              className={tab === "MAKEUP" ? "active" : ""}
              onClick={() => setTab("MAKEUP")}
            >
              Absensi Susulan
            </button>
          </div>
          <label>
            Alasan <span className="required-hint">minimal 20 karakter</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={4}
            />
          </label>
          <button className="primary-button" type="submit">
            Kirim Permintaan
          </button>
        </form>
      )}
      <div className="request-list">
        {requests.map((item) => (
          <article className="request-card" key={item.id}>
            <div>
              <span className="overline">
                {item.type === "MAKEUP" ? "Susulan" : "Koreksi"}
              </span>
              <strong>{item.reason}</strong>
              <span className={`status-label ${item.status.toLowerCase()}`}>
                {item.status}
              </span>
            </div>
            {item.status === "PENDING" &&
              session?.role !== "EMPLOYEE" &&
              session?.role !== "AUDITOR" && (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => void approve(item.id)}
                >
                  Setujui
                </button>
              )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function DevicesPage() {
  const { session } = useAuth();
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [devices, setDevices] = useState([
    {
      id: "DEV-1",
      browser: "Chrome",
      model: "Android",
      status: "ACTIVE",
      last_used: "Baru saja",
    },
  ]);

  useEffect(() => {
    if (!session?.preview) {
      void apiRequest<typeof devices>("/devices")
        .then(setDevices)
        .catch((caught) =>
          setError(
            caught instanceof Error
              ? caught.message
              : "Perangkat gagal dimuat.",
          ),
        );
    }
  }, [session?.preview]);

  const revoke = async (id: string) => {
    setBusyId(id);
    setError("");
    if (!session?.preview) {
      try {
        await apiRequest(`/devices/${id}/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Dicabut oleh pengguna berwenang" }),
        });
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Perangkat gagal dicabut.",
        );
      }
    }
    setDevices((items) =>
      items.map((item) =>
        item.id === id ? { ...item, status: "REVOKED" } : item,
      ),
    );
    setBusyId("");
  };

  return (
    <section>
      <PageHeading title="Perangkat terdaftar" />
      {error && (
        <div className="alert danger" role="alert">
          {error}
        </div>
      )}
      <div className="device-list">
        {devices.map((device) => (
          <article className="device-card" key={device.id}>
            <div>
              <strong>
                {device.browser} · {device.model}
              </strong>
              <span>{device.last_used}</span>
            </div>
            <span className={`status-label ${device.status.toLowerCase()}`}>
              {device.status === "ACTIVE" ? "Aktif" : "Dicabut"}
            </span>
            {device.status === "ACTIVE" && session?.role !== "EMPLOYEE" && (
              <button
                className="danger-button"
                type="button"
                disabled={busyId === device.id}
                onClick={() => void revoke(device.id)}
              >
                Cabut
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function SupervisorDashboard() {
  return (
    <section>
      <PageHeading
        title="Dasbor Supervisor"
        note="Ringkasan site dan antrean yang perlu ditinjau."
      />
      <div className="summary-grid">
        <article>
          <span>Sesi berlangsung</span>
          <strong>18</strong>
        </article>
        <article>
          <span>Permintaan menunggu</span>
          <strong>6</strong>
        </article>
        <article>
          <span>Bendera anomali</span>
          <strong>3</strong>
        </article>
      </div>
      <div className="action-grid">
        <a className="work-card" href="/supervisor/konfirmasi-karyawan">
          <strong>Konfirmasi karyawan</strong>
          <span>Verifikasi muka ke muka dan terbitkan PIN awal.</span>
        </a>
        <a className="work-card" href="/supervisor/tinjauan-foto">
          <strong>Tinjauan foto</strong>
          <span>Periksa sampel foto mingguan.</span>
        </a>
        <a className="work-card" href="/anomali">
          <strong>Anomali</strong>
          <span>Lihat bendera yang perlu tindak lanjut.</span>
        </a>
      </div>
    </section>
  );
}

export function AnomalyPage() {
  const { session } = useAuth();
  const [flags, setFlags] = useState([
    {
      id: "F-1",
      type: "SHORT_SESSION",
      subject: "Ayu Pratama",
      status: "OPEN",
    },
  ]);

  useEffect(() => {
    if (!session?.preview) {
      void apiRequest<typeof flags>("/anomalies/flags")
        .then(setFlags)
        .catch(() => undefined);
    }
  }, [session?.preview]);

  const review = async (id: string) => {
    if (!session?.preview) {
      await apiRequest(`/anomalies/flags/${id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          review_status: "REVIEWED_NORMAL",
          notes: "Ditinjau.",
        }),
      });
    }
    setFlags((items) =>
      items.map((item) =>
        item.id === id ? { ...item, status: "REVIEWED_NORMAL" } : item,
      ),
    );
  };

  return (
    <section>
      <PageHeading title="Tinjauan anomali" />
      <div className="request-list">
        {flags.map((flag) => (
          <article className="request-card" key={flag.id}>
            <div>
              <span className="overline">{flag.type}</span>
              <strong>{flag.subject}</strong>
            </div>
            {flag.status === "OPEN" && (
              <button
                className="secondary-button"
                type="button"
                onClick={() => void review(flag.id)}
              >
                Tinjau sebagai wajar
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function RecapPage() {
  return (
    <section>
      <PageHeading
        title="Rekap periode"
        note="Periode terbuka atau terkunci."
      />
      <div className="filter-bar">
        <label>
          Bulan
          <input type="month" defaultValue="2026-12" />
        </label>
        <label>
          Site
          <select>
            <option>Semua site</option>
            <option>Site Pusat</option>
          </select>
        </label>
      </div>
      <div className="table-shell">
        <table>
          <thead>
            <tr>
              <th>Karyawan</th>
              <th>Hadir</th>
              <th>Belum Pulang</th>
              <th>Tidak Lengkap</th>
              <th>Durasi</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Ayu Pratama</td>
              <td>19</td>
              <td>1</td>
              <td>0</td>
              <td>152 jam</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function MasterPage() {
  return (
    <section>
      <PageHeading
        title="Master data"
        note="Kelola karyawan, site, shift, penugasan, dan staf."
      />
      <div className="action-grid">
        <button className="work-card" type="button">
          <strong>Karyawan</strong>
          <span>Tambah, aktifkan, dan konfirmasi karyawan.</span>
        </button>
        <button className="work-card" type="button">
          <strong>Site & Shift</strong>
          <span>Atur lokasi, radius, zona waktu, dan jadwal.</span>
        </button>
        <button className="work-card" type="button">
          <strong>Penugasan</strong>
          <span>Kelola pindah tetap dan penugasan sementara.</span>
        </button>
        <button className="work-card" type="button">
          <strong>Staf</strong>
          <span>Kelola role dan persetujuan ganda.</span>
        </button>
      </div>
    </section>
  );
}

export function ConfigPage() {
  const { session } = useAuth();
  const [error, setError] = useState("");
  const [active, setActive] = useState<{
    company_name?: string;
    reporting_timezone?: string;
  } | null>(null);

  useEffect(() => {
    if (session?.preview) {
      setActive({
        company_name: "Web Absen",
        reporting_timezone: "Asia/Jakarta",
      });
      return;
    }
    void apiRequest<typeof active>("/config/active")
      .then(setActive)
      .catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : "Pengaturan gagal dimuat.",
        ),
      );
  }, [session?.preview]);

  return (
    <section>
      <PageHeading title="Pengaturan" />
      {error && (
        <div className="alert danger" role="alert">
          {error}
        </div>
      )}
      <div className="settings-grid">
        <article>
          <span>Nama perusahaan</span>
          <strong>{active?.company_name ?? "Belum diatur"}</strong>
        </article>
        <article>
          <span>Zona waktu rekap</span>
          <strong>{active?.reporting_timezone ?? "Asia/Jakarta"}</strong>
        </article>
      </div>
      <button className="secondary-button" type="button">
        Ajukan perubahan
      </button>
    </section>
  );
}

export function IntegrityPage() {
  const { session } = useAuth();
  const [status, setStatus] = useState("Utuh");
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    setBusy(true);
    if (session?.preview) {
      setStatus("Utuh");
    } else {
      try {
        const result = await apiRequest<{ status: string }>(
          "/integrity/verify",
          { method: "POST" },
        );
        setStatus(result.status);
      } catch {
        setStatus("Tidak Dapat Diverifikasi");
      }
    }
    setBusy(false);
  };

  return (
    <section>
      <PageHeading title="Status integritas" />
      <article className="integrity-card">
        <span className="integrity-status">{status}</span>
        <div>
          <strong>Rantai absensi dan audit</strong>
          <span>Verifikasi internal dan checkpoint harian.</span>
        </div>
        <button
          className="primary-button"
          type="button"
          disabled={busy}
          onClick={() => void verify()}
        >
          {busy ? "Memverifikasi..." : "Verifikasi Sekarang"}
        </button>
      </article>
    </section>
  );
}

export function AuditLogPage() {
  return (
    <section>
      <PageHeading title="Log audit" />
      <div className="table-shell">
        <table>
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Aktor</th>
              <th>Tindakan</th>
              <th>Hasil</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>08 Des 2026 10:15</td>
              <td>Admin HR</td>
              <td>LOGIN_STAFF</td>
              <td>Berhasil</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function WeeklyReportsPage() {
  return (
    <section>
      <PageHeading title="Laporan mingguan" />
      <article className="work-card static">
        <strong>Laporan master 30 Nov–6 Des</strong>
        <span>
          Perubahan master dan konfigurasi menunggu peninjauan Auditor.
        </span>
        <button className="secondary-button" type="button">
          Tandai Ditinjau
        </button>
      </article>
    </section>
  );
}

export function NotificationsPage() {
  const { session } = useAuth();
  const [items, setItems] = useState([
    {
      id: "N-1",
      title: "Tidak ada notifikasi baru",
      body: "Pembaruan akun dan permintaan akan muncul di sini.",
    },
  ]);
  useEffect(() => {
    if (!session?.preview) {
      void apiRequest<typeof items>("/notifications")
        .then(setItems)
        .catch(() => undefined);
    }
  }, [session?.preview]);
  return (
    <section>
      <PageHeading title="Notifikasi" />
      <div className="notice-list">
        {items.map((item) => (
          <article key={item.id}>
            <strong>{item.title}</strong>
            <span>{item.body}</span>
          </article>
        ))}
      </div>
    </section>
  );
}

export function SetupPage() {
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);
  useEffect(() => {
    void apiRequest<{ setup_completed: boolean }>("/setup/status")
      .then((value) => setCompleted(value.setup_completed))
      .catch((caught) =>
        setError(
          caught instanceof Error
            ? caught.message
            : "Status persiapan tidak dapat dimuat.",
        ),
      );
  }, []);
  if (completed)
    return (
      <section>
        <div className="empty-state">
          <strong>Persiapan awal sudah ditutup.</strong>
        </div>
      </section>
    );
  return (
    <section className="setup-layout">
      <PageHeading
        title="Persiapan awal"
        note="Langkah pertama instalasi perusahaan."
      />
      {error && (
        <div className="alert danger" role="alert">
          {error}
        </div>
      )}
      <form
        className="request-form"
        onSubmit={(event) => event.preventDefault()}
      >
        <label>
          Nama perusahaan
          <input name="company_name" required />
        </label>
        <label>
          Zona waktu rekap
          <input
            name="reporting_timezone"
            defaultValue="Asia/Jakarta"
            required
          />
        </label>
        <button className="primary-button" type="submit">
          Lanjutkan
        </button>
      </form>
    </section>
  );
}

export function StaffResetPage() {
  const [sent, setSent] = useState(false);
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <h1>Reset sandi Auditor</h1>
        {sent ? (
          <div className="alert info">
            Jika akun aktif, tautan reset akan dikirim.
          </div>
        ) : (
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              setSent(true);
            }}
          >
            <label>
              Nama pengguna atau email
              <input name="username_or_email" required />
            </label>
            <button className="primary-button" type="submit">
              Kirim Permintaan
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

export function StaffSecurityPage() {
  return (
    <section>
      <PageHeading title="Keamanan akun" />
      <article className="settings-grid">
        <div>
          <span>TOTP</span>
          <strong>Belum aktif</strong>
        </div>
      </article>
      <button className="primary-button" type="button">
        Mulai Enroll TOTP
      </button>
    </section>
  );
}
