import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { useAuth } from "../auth";
import { mapGeolocationError } from "../utils";

type AttendanceStatus = {
  permitted_action: "CHECK_IN" | "CHECK_OUT" | null;
  disabled_reason?: string;
  site_name?: string;
  site_timezone?: string;
  open_session?: {
    checkin_at?: string;
    status?: "IN_PROGRESS";
  } | null;
};

type LocationFix = {
  gps_status: "OK" | "DENIED" | "UNAVAILABLE";
  lat?: number;
  lng?: number;
  accuracy_m?: number;
};

export function AttendancePage() {
  const { session } = useAuth();
  const [status, setStatus] = useState<AttendanceStatus | null>(null);
  const [phase, setPhase] = useState<
    "status" | "location" | "camera" | "saved"
  >("status");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [location, setLocation] = useState<LocationFix | null>(null);
  const [token, setToken] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    if (session?.preview) {
      setStatus({
        permitted_action: "CHECK_IN",
        site_name: "Site Pusat",
        site_timezone: "Asia/Jakarta",
        open_session: null,
      });
      return;
    }
    void apiRequest<AttendanceStatus>("/attendance/status")
      .then((value) => active && setStatus(value))
      .catch(
        (caught) =>
          active &&
          setError(
            caught instanceof Error
              ? caught.message
              : "Status absensi tidak dapat dimuat.",
          ),
      );
    return () => {
      active = false;
    };
  }, [session?.preview]);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, phase]);

  useEffect(
    () => () => stream?.getTracks().forEach((track) => track.stop()),
    [stream],
  );

  const requestLocation = () =>
    new Promise<LocationFix>((resolve) => {
      if (!navigator.geolocation) {
        resolve({ gps_status: "UNAVAILABLE" });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) =>
          resolve({
            gps_status: "OK",
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy_m: position.coords.accuracy,
          }),
        (geoError) =>
          resolve(
            geoError.code === geoError.PERMISSION_DENIED
              ? { gps_status: "DENIED" }
              : { gps_status: "UNAVAILABLE" },
          ),
        { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 },
      );
    });

  const beginAttendance = async () => {
    if (!status?.permitted_action) return;
    setBusy(true);
    setError("");
    setPhase("location");
    try {
      const fix = await requestLocation();
      setLocation(fix);
      if (fix.gps_status !== "OK") {
        const mapped = mapGeolocationError({
          code: fix.gps_status === "DENIED" ? 1 : 2,
          message: "",
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
        setError(mapped.message);
        setBusy(false);
        return;
      }

      if (session?.preview) {
        setToken("PRATINJAU-TOKEN");
        setPhase("camera");
        setBusy(false);
        await openCamera();
        return;
      }

      const stage1 = await apiRequest<{
        attendance_token: string;
        expires_at: string;
        site_name: string;
        site_timezone: string;
      }>("/attendance/stage1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intended_type: status.permitted_action,
          ...fix,
        }),
      });
      setToken(stage1.attendance_token);
      setPhase("camera");
      await openCamera();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Validasi lokasi gagal.",
      );
    } finally {
      setBusy(false);
    }
  };

  const openCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Browser ini tidak menyediakan akses kamera.");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      setStream(media);
    } catch {
      setError("Aktifkan izin kamera lalu coba lagi.");
    }
  };

  const captureAndSubmit = async () => {
    if (!videoRef.current || !canvasRef.current || !location) return;
    setBusy(true);
    setError("");
    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = Math.max(320, video.videoWidth);
      canvas.height = Math.max(240, video.videoHeight);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Foto tidak dapat diproses.");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error("FOTO-GAGAL"))),
          "image/jpeg",
          0.82,
        ),
      );

      if (session?.preview) {
        setConfirmation(
          `${status?.permitted_action === "CHECK_OUT" ? "Pulang" : "Masuk"} tersimpan untuk pratinjau`,
        );
        setPhase("saved");
        stream?.getTracks().forEach((track) => track.stop());
        setStream(null);
        return;
      }

      const form = new FormData();
      form.set("attendance_token", token);
      form.set("gps_status", location.gps_status);
      if (location.lat !== undefined) form.set("lat", String(location.lat));
      if (location.lng !== undefined) form.set("lng", String(location.lng));
      if (location.accuracy_m !== undefined) {
        form.set("accuracy_m", String(location.accuracy_m));
      }
      form.set("photo", blob, "selfie.jpg");

      const result = await apiRequest<{
        event_id: string;
        event_type: "CHECK_IN" | "CHECK_OUT";
        server_timestamp_local: string;
        timezone_label: string;
        employee_name: string;
        site_name: string;
      }>("/attendance/stage2", {
        method: "POST",
        body: form,
      });
      setConfirmation(
        `${result.event_type === "CHECK_OUT" ? "Pulang" : "Masuk"} tersimpan pada ${result.server_timestamp_local} ${result.timezone_label}`,
      );
      setPhase("saved");
      stream?.getTracks().forEach((track) => track.stop());
      setStream(null);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Foto wajib diambil dari kamera.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (phase === "saved") {
    return (
      <section className="attendance-layout">
        <div className="success-card" role="status" aria-live="polite">
          <div className="success-seal" aria-hidden="true">
            ✓
          </div>
          <p className="overline">Absensi tersimpan</p>
          <h1>{confirmation}</h1>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setPhase("status");
              setConfirmation("");
              setStatus((value) =>
                value
                  ? {
                      ...value,
                      permitted_action:
                        value.permitted_action === "CHECK_IN"
                          ? "CHECK_OUT"
                          : "CHECK_IN",
                    }
                  : value,
              );
            }}
          >
            Kembali
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="attendance-layout">
      <header className="page-heading">
        <div>
          <p className="overline">Hari ini</p>
          <h1>Catat kehadiran</h1>
        </div>
        {status?.site_name && (
          <div className="site-chip">
            <span>Site aktif</span>
            <strong>{status.site_name}</strong>
          </div>
        )}
      </header>

      {error && (
        <div className="alert danger" role="alert" aria-live="polite">
          {error}
        </div>
      )}

      {phase === "status" && (
        <div className="attendance-action-panel">
          <div className="status-rail">
            <span
              className={
                status?.open_session ? "status-dot warning" : "status-dot"
              }
            />
            <div>
              <span>Status sesi</span>
              <strong>
                {status?.open_session ? "Belum Pulang" : "Siap Absen Masuk"}
              </strong>
            </div>
          </div>
          <button
            className="attendance-button"
            type="button"
            disabled={busy || !status?.permitted_action}
            onClick={beginAttendance}
          >
            {status?.permitted_action === "CHECK_OUT"
              ? "Absen Pulang"
              : "Absen Masuk"}
          </button>
          {status?.disabled_reason && (
            <p className="disabled-note">{status.disabled_reason}</p>
          )}
        </div>
      )}

      {phase === "location" && (
        <div className="attendance-progress" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <strong>Membaca lokasi GPS</strong>
          <p>Maksimal 30 detik.</p>
        </div>
      )}

      {phase === "camera" && (
        <div className="camera-panel">
          <div className="camera-frame">
            <video ref={videoRef} autoPlay playsInline muted />
            <div className="face-guide" aria-hidden="true" />
          </div>
          <canvas ref={canvasRef} hidden />
          <p className="camera-help">Posisikan wajah di dalam bingkai.</p>
          <button
            className="primary-button"
            type="button"
            disabled={busy || (!stream && !session?.preview)}
            onClick={captureAndSubmit}
          >
            {busy ? "Mengunggah..." : "Ambil Foto & Simpan"}
          </button>
        </div>
      )}
    </section>
  );
}
