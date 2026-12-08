import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { apiRequest } from "../api/client";
import { useAuth, type UserRole } from "../auth";
import { pinSchema } from "../utils";

type LoginMode = "employee" | "staff";

export function LoginPage() {
  const [mode, setMode] = useState<LoginMode>("employee");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { setSession } = useAuth();
  const navigate = useNavigate();

  const employeeLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const employeeCode = String(form.get("employee_code") ?? "").trim();
    const pin = String(form.get("pin") ?? "");
    const pinResult = pinSchema.safeParse(pin);
    if (!employeeCode) {
      setError("Masukkan ID karyawan.");
      return;
    }
    if (!pinResult.success) {
      setError(pinResult.error.issues[0]?.message ?? "PIN tidak valid.");
      return;
    }

    setBusy(true);
    try {
      const result = await apiRequest<{
        role?: UserRole;
        name?: string;
        must_change_pin?: boolean;
        privacy_consent_required?: boolean;
      }>("/auth/employee/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee_code: employeeCode,
          pin,
          client_device_attrs: {
            browser_name: navigator.userAgent,
          },
        }),
      });
      setSession({
        role: "EMPLOYEE",
        name: result.name ?? "Karyawan",
        employeeCode,
      });
      navigate("/absen");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "ID atau PIN tidak sesuai.",
      );
    } finally {
      setBusy(false);
    }
  };

  const staffLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const role = String(form.get("role") ?? "SITE_SUPERVISOR") as UserRole;
    const username = String(form.get("username") ?? "").trim();
    if (!username) {
      setError("Masukkan nama pengguna.");
      setBusy(false);
      return;
    }
    try {
      const result = await apiRequest<{ role?: UserRole; name?: string }>(
        "/auth/staff/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username,
            password: String(form.get("password") ?? ""),
            totp_code: String(form.get("totp_code") ?? "") || undefined,
          }),
        },
      );
      const resolvedRole = result.role ?? role;
      setSession({
        role: resolvedRole,
        name: result.name ?? "Pengguna staf",
      });
      navigate(
        resolvedRole === "HR_ADMIN"
          ? "/hr/master"
          : resolvedRole === "AUDITOR"
            ? "/auditor/integritas"
            : "/supervisor/dasbor",
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Nama pengguna atau kata sandi tidak sesuai.",
      );
    } finally {
      setBusy(false);
    }
  };

  const enterPreview = (role: UserRole) => {
    if (!import.meta.env.DEV) return;
    setSession({
      role,
      name:
        role === "EMPLOYEE"
          ? "Ayu Pratama"
          : role === "SITE_SUPERVISOR"
            ? "Budi Santoso"
            : role === "HR_ADMIN"
              ? "Sari Maharani"
              : "Dewi Auditor",
      preview: true,
    });
    navigate(
      role === "EMPLOYEE"
        ? "/absen"
        : role === "SITE_SUPERVISOR"
          ? "/supervisor/dasbor"
          : role === "HR_ADMIN"
            ? "/hr/master"
            : "/auditor/integritas",
    );
  };

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">
            W
          </span>
          <span>Web Absen</span>
        </div>
        <p className="overline">Portal absensi site</p>
        <h1 id="auth-title">
          {mode === "employee" ? "Masuk untuk absen" : "Masuk sebagai staf"}
        </h1>

        <div className="segmented" role="tablist" aria-label="Jenis pengguna">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "employee"}
            className={mode === "employee" ? "active" : ""}
            onClick={() => setMode("employee")}
          >
            Karyawan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "staff"}
            className={mode === "staff" ? "active" : ""}
            onClick={() => setMode("staff")}
          >
            Staf
          </button>
        </div>

        {error && (
          <div className="alert danger" role="alert" aria-live="polite">
            {error}
          </div>
        )}

        {mode === "employee" ? (
          <form className="form-stack" onSubmit={employeeLogin}>
            <label>
              ID karyawan
              <input
                name="employee_code"
                autoComplete="username"
                inputMode="text"
                required
              />
            </label>
            <label>
              PIN
              <input
                name="pin"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                maxLength={10}
                required
              />
            </label>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? "Memeriksa..." : "Masuk"}
            </button>
          </form>
        ) : (
          <form className="form-stack" onSubmit={staffLogin}>
            <label>
              Peran
              <select name="role" defaultValue="SITE_SUPERVISOR">
                <option value="SITE_SUPERVISOR">Supervisor Site</option>
                <option value="HR_ADMIN">Admin HR</option>
                <option value="AUDITOR">Auditor</option>
              </select>
            </label>
            <label>
              Nama pengguna
              <input name="username" autoComplete="username" required />
            </label>
            <label>
              Kata sandi
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              Kode TOTP <span className="optional">(jika diminta)</span>
              <input name="totp_code" inputMode="numeric" maxLength={6} />
            </label>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? "Memeriksa..." : "Masuk"}
            </button>
            <a className="link" href="/staf/reset-sandi">
              Lupa sandi Auditor?
            </a>
          </form>
        )}

        {import.meta.env.DEV && (
          <details className="preview-picker">
            <summary>Buka pratinjau antarmuka</summary>
            <div className="preview-roles">
              {(
                [
                  "EMPLOYEE",
                  "SITE_SUPERVISOR",
                  "HR_ADMIN",
                  "AUDITOR",
                ] as UserRole[]
              ).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => enterPreview(role)}
                >
                  {role === "EMPLOYEE"
                    ? "Karyawan"
                    : role === "SITE_SUPERVISOR"
                      ? "Supervisor"
                      : role === "HR_ADMIN"
                        ? "Admin HR"
                        : "Auditor"}
                </button>
              ))}
            </div>
          </details>
        )}
      </section>
    </main>
  );
}
