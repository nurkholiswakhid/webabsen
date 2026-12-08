import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider, useAuth } from "./auth";
import { RequireRole, Shell } from "./components/Shell";
import { AttendancePage } from "./routes/Attendance";
import { LoginPage } from "./routes/Login";
import {
  AnomalyPage,
  AuditLogPage,
  ConfigPage,
  DevicesPage,
  HistoryPage,
  IntegrityPage,
  MasterPage,
  NotificationsPage,
  RecapPage,
  RequestsPage,
  SetupPage,
  StaffResetPage,
  StaffSecurityPage,
  SupervisorDashboard,
  WeeklyReportsPage,
} from "./routes/Workspace";

function RootRedirect() {
  const { session } = useAuth();
  if (!session) return <Navigate to="/masuk" replace />;
  if (session.role === "EMPLOYEE") return <Navigate to="/absen" replace />;
  if (session.role === "SITE_SUPERVISOR")
    return <Navigate to="/supervisor/dasbor" replace />;
  if (session.role === "HR_ADMIN") return <Navigate to="/hr/master" replace />;
  return <Navigate to="/auditor/integritas" replace />;
}

function SimplePage({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <header className="page-heading">
        <div>
          <p className="overline">Web Absen</p>
          <h1>{title}</h1>
        </div>
      </header>
      <div className="work-card static">
        <strong>{text}</strong>
      </div>
    </section>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/persiapan-awal" element={<SetupPage />} />
      <Route path="/masuk" element={<LoginPage />} />
      <Route path="/staf/masuk" element={<LoginPage />} />
      <Route path="/staf/reset-sandi" element={<StaffResetPage />} />

      <Route
        element={
          <RequireRole
            roles={["EMPLOYEE", "SITE_SUPERVISOR", "HR_ADMIN", "AUDITOR"]}
          >
            <Shell />
          </RequireRole>
        }
      >
        <Route
          path="/absen"
          element={
            <RequireRole roles={["EMPLOYEE"]}>
              <AttendancePage />
            </RequireRole>
          }
        />
        <Route path="/riwayat" element={<HistoryPage />} />
        <Route path="/koreksi" element={<RequestsPage />} />
        <Route path="/perangkat" element={<DevicesPage />} />
        <Route path="/notifikasi" element={<NotificationsPage />} />
        <Route
          path="/staf/keamanan"
          element={
            <RequireRole roles={["SITE_SUPERVISOR", "HR_ADMIN", "AUDITOR"]}>
              <StaffSecurityPage />
            </RequireRole>
          }
        />
        <Route
          path="/supervisor/dasbor"
          element={
            <RequireRole roles={["SITE_SUPERVISOR"]}>
              <SupervisorDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/supervisor/konfirmasi-karyawan"
          element={
            <RequireRole roles={["SITE_SUPERVISOR"]}>
              <SimplePage
                title="Konfirmasi karyawan"
                text="Konfirmasi muka ke muka sebelum PIN awal diterbitkan."
              />
            </RequireRole>
          }
        />
        <Route
          path="/supervisor/tinjauan-foto"
          element={
            <RequireRole roles={["SITE_SUPERVISOR"]}>
              <SimplePage
                title="Tinjauan foto"
                text="Sampel foto mingguan menunggu peninjauan."
              />
            </RequireRole>
          }
        />
        <Route
          path="/anomali"
          element={
            <RequireRole roles={["SITE_SUPERVISOR", "HR_ADMIN", "AUDITOR"]}>
              <AnomalyPage />
            </RequireRole>
          }
        />
        <Route
          path="/rekap"
          element={
            <RequireRole roles={["SITE_SUPERVISOR", "HR_ADMIN", "AUDITOR"]}>
              <RecapPage />
            </RequireRole>
          }
        />
        <Route
          path="/hr/master"
          element={
            <RequireRole roles={["HR_ADMIN"]}>
              <MasterPage />
            </RequireRole>
          }
        />
        <Route
          path="/hr/master/*"
          element={
            <RequireRole roles={["HR_ADMIN"]}>
              <MasterPage />
            </RequireRole>
          }
        />
        <Route
          path="/hr/pengaturan"
          element={
            <RequireRole roles={["HR_ADMIN"]}>
              <ConfigPage />
            </RequireRole>
          }
        />
        <Route
          path="/auditor/integritas"
          element={
            <RequireRole roles={["AUDITOR"]}>
              <IntegrityPage />
            </RequireRole>
          }
        />
        <Route
          path="/auditor/audit-log"
          element={
            <RequireRole roles={["AUDITOR", "HR_ADMIN"]}>
              <AuditLogPage />
            </RequireRole>
          }
        />
        <Route
          path="/auditor/laporan-mingguan"
          element={
            <RequireRole roles={["AUDITOR"]}>
              <WeeklyReportsPage />
            </RequireRole>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
