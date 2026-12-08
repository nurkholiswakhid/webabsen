import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type UserRole = "EMPLOYEE" | "SITE_SUPERVISOR" | "HR_ADMIN" | "AUDITOR";

export type Session = {
  role: UserRole;
  name: string;
  employeeCode?: string;
  preview?: boolean;
};

type AuthContextValue = {
  session: Session | null;
  setSession: (session: Session | null) => void;
  logout: () => void;
};

const storageKey = "webabsen-preview-session";
const AuthContext = createContext<AuthContextValue | null>(null);

function readSession(): Session | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value ? (JSON.parse(value) as Session) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(readSession);

  const setSession = (next: Session | null) => {
    setSessionState(next);
    if (next) localStorage.setItem(storageKey, JSON.stringify(next));
    else localStorage.removeItem(storageKey);
  };

  const logout = () => setSession(null);
  const value = useMemo(() => ({ session, setSession, logout }), [session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
