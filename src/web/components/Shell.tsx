import { Navigate, NavLink, Outlet, useNavigate } from "react-router";
import { useState, type ReactNode } from "react";
import { useAuth, type UserRole } from "../auth";
import { apiRequest } from "../api/client";

const roleName: Record<UserRole, string> = {
  EMPLOYEE: "Karyawan",
  SITE_SUPERVISOR: "Supervisor Site",
  HR_ADMIN: "Admin HR",
  AUDITOR: "Auditor",
};

const employeeNav: Array<[string, string]> = [
  ["/absen", "Absen"],
  ["/riwayat", "Riwayat"],
  ["/koreksi", "Permintaan"],
  ["/perangkat", "Perangkat"],
];

const staffNav: Record<UserRole, Array<[string, string]>> = {
  EMPLOYEE: employeeNav,
  SITE_SUPERVISOR: [
    ["/supervisor/dasbor", "Dasbor"],
    ["/riwayat", "Riwayat"],
    ["/koreksi", "Permintaan"],
    ["/anomali", "Anomali"],
  ],
  HR_ADMIN: [
    ["/hr/master", "Master"],
    ["/hr/pengaturan", "Pengaturan"],
    ["/rekap", "Rekap"],
    ["/koreksi", "Permintaan"],
  ],
  AUDITOR: [
    ["/auditor/integritas", "Integritas"],
    ["/auditor/audit-log", "Audit"],
    ["/auditor/laporan-mingguan", "Laporan"],
    ["/rekap", "Rekap"],
  ],
};

export function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: ReactNode;
}) {
  const { session } = useAuth();
  if (!session || !roles.includes(session.role)) {
    return <NavigateToLogin />;
  }
  return children;
}

function NavigateToLogin() {
  return <Navigate to={sessionLoginPath()} replace />;
}

function sessionLoginPath() {
  return "/masuk";
}

export function Shell() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [noticeOpen, setNoticeOpen] = useState(false);
  const role = session?.role ?? "EMPLOYEE";
  const navItems = role === "EMPLOYEE" ? employeeNav : staffNav[role];

  const onLogout = async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      logout();
      navigate("/masuk", { replace: true });
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink
          className="brand"
          to={role === "EMPLOYEE" ? "/absen" : "/riwayat"}
        >
          <span className="brand-mark" aria-hidden="true">
            W
          </span>
          <span>Web Absen</span>
        </NavLink>
        <div className="topbar-actions">
          <button
            className="icon-button"
            type="button"
            aria-label="Notifikasi"
            onClick={() => setNoticeOpen((value) => !value)}
          >
            <span aria-hidden="true">●</span>
          </button>
          {session?.preview && <span className="preview-badge">Pratinjau</span>}
          <div className="profile-chip">
            <strong>{session?.name ?? "Pengguna"}</strong>
            <span>{roleName[role]}</span>
          </div>
          <button className="text-button" type="button" onClick={onLogout}>
            Keluar
          </button>
        </div>
      </header>

      {noticeOpen && (
        <aside className="notice-drawer" aria-label="Notifikasi">
          <div className="section-heading">
            <div>
              <p className="overline">Terbaru</p>
              <h2>Notifikasi</h2>
            </div>
            <button
              className="text-button"
              type="button"
              onClick={() => setNoticeOpen(false)}
            >
              Tutup
            </button>
          </div>
          <div className="notice-item">
            <strong>Belum ada notifikasi baru</strong>
            <span>Pembaruan akan muncul di sini.</span>
          </div>
        </aside>
      )}

      <aside className="sidebar" aria-label="Navigasi utama">
        <nav>
          {navItems.map(([path, label]) => (
            <NavLink
              key={path}
              to={path ?? "/"}
              className={({ isActive }) =>
                isActive ? "nav-link active" : "nav-link"
              }
            >
              {label}
            </NavLink>
          ))}
          {role !== "EMPLOYEE" && (
            <NavLink
              to="/notifikasi"
              className={({ isActive }) =>
                isActive ? "nav-link active" : "nav-link"
              }
            >
              Notifikasi
            </NavLink>
          )}
        </nav>
      </aside>

      <main className="main-content">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Navigasi ponsel">
        {navItems.slice(0, 4).map(([path, label]) => (
          <NavLink
            key={path}
            to={path ?? "/"}
            className={({ isActive }) =>
              isActive ? "bottom-link active" : "bottom-link"
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
