import { useEffect, useState } from "react";
import { Eye, EyeOff, Lock, LogIn, ShieldCheck, WifiOff } from "lucide-react";
import {
  getEnvDiagnostics,
  getRememberMePreference,
  SAVED_EMAIL_KEY,
  setRememberMePreference,
  supabase,
} from "../services/supabaseClient.js";
import { formatErrorForUser } from "../utils/errorMapper.js";

function readSavedEmail() {
  try {
    return window.localStorage.getItem(SAVED_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

function writeSavedEmail(email) {
  try {
    if (email) {
      window.localStorage.setItem(SAVED_EMAIL_KEY, email);
    } else {
      window.localStorage.removeItem(SAVED_EMAIL_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function hasPersistedLocalAuthToken() {
  try {
    if (!getRememberMePreference()) return false;
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
        return Boolean(window.localStorage.getItem(k));
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function AuthGate({ children }) {
  const diag = getEnvDiagnostics();
  const [checking, setChecking] = useState(
    () => diag.isConfigured && Boolean(supabase),
  );
  const [session, setSession] = useState(null);
  const [offlineEmail, setOfflineEmail] = useState(() => {
    if (
      typeof navigator !== "undefined" &&
      !navigator.onLine &&
      getRememberMePreference()
    ) {
      const email = readSavedEmail();
      if (email || hasPersistedLocalAuthToken()) return email || "Owner";
    }
    return "";
  });

  const [rememberMe, setRememberMe] = useState(() => getRememberMePreference());
  const [email, setEmail] = useState(() =>
    getRememberMePreference() ? readSavedEmail() : "",
  );
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!diag.isConfigured || !supabase) {
      return undefined;
    }

    let active = true;

    const verifySession = async () => {
      try {
        const { data, error: sessErr } = await supabase.auth.getSession();
        if (!active) return;
        const activeSession = data?.session || null;
        if (activeSession) {
          setSession(activeSession);
          const userEmail = activeSession.user?.email || "Owner";
          if (getRememberMePreference()) {
            writeSavedEmail(userEmail);
          }
          setOfflineEmail("");
        } else if (
          !navigator.onLine &&
          getRememberMePreference() &&
          (readSavedEmail() || hasPersistedLocalAuthToken())
        ) {
          setOfflineEmail(readSavedEmail() || "Owner");
        } else {
          setSession(null);
          if (sessErr && navigator.onLine) {
            setError(formatErrorForUser(sessErr));
          }
        }
      } catch (err) {
        if (!active) return;
        if (
          !navigator.onLine &&
          getRememberMePreference() &&
          (readSavedEmail() || hasPersistedLocalAuthToken())
        ) {
          setOfflineEmail(readSavedEmail() || "Owner");
        } else {
          setError(formatErrorForUser(err));
        }
      } finally {
        if (active) setChecking(false);
      }
    };

    verifySession();

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSess) => {
      if (!active) return;
      if (nextSess) {
        setSession(nextSess);
        if (getRememberMePreference()) {
          writeSavedEmail(nextSess.user?.email || "Owner");
        }
        setOfflineEmail("");
        setError("");
      } else if (event === "SIGNED_OUT") {
        setSession(null);
        setOfflineEmail("");
        if (!getRememberMePreference()) {
          writeSavedEmail("");
        }
      } else if (
        !navigator.onLine &&
        getRememberMePreference() &&
        (readSavedEmail() || hasPersistedLocalAuthToken())
      ) {
        setOfflineEmail(readSavedEmail() || "Owner");
      } else {
        setSession(null);
      }
      setChecking(false);
    });

    const handleOnline = () => {
      verifySession();
    };
    window.addEventListener("online", handleOnline);

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
      window.removeEventListener("online", handleOnline);
    };
  }, [diag.isConfigured]);

  const handleToggleRememberMe = (checked) => {
    setRememberMe(checked);
    setRememberMePreference(checked);
    if (!checked) {
      writeSavedEmail("");
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (submitting || !supabase) return;
    if (!email.trim() || !password) {
      setError("Email dan kata sandi Owner wajib diisi.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      // Persist preference before sign-in so the storage adapter writes to localStorage or sessionStorage immediately.
      setRememberMePreference(rememberMe);

      const { data, error: signInErr } = await supabase.auth.signInWithPassword(
        {
          email: email.trim(),
          password,
        },
      );
      if (signInErr) {
        setError(formatErrorForUser(signInErr));
        return;
      }
      if (data?.session) {
        setSession(data.session);
        const ownerEmail = data.session.user?.email || email.trim();
        writeSavedEmail(rememberMe ? ownerEmail : "");
        setPassword("");
      }
    } catch (err) {
      setError(formatErrorForUser(err, "Gagal masuk ke Supabase Auth."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setOfflineEmail("");
    setSession(null);
    if (!getRememberMePreference()) {
      writeSavedEmail("");
      setEmail("");
    }
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore network errors during offline signout; adapter removes both storages
      }
    }
  };

  const renderApp = (authUser) =>
    typeof children === "function"
      ? children({
          authUser,
          onLogout: diag.isConfigured ? handleLogout : null,
        })
      : children;

  if (!diag.isConfigured) {
    return renderApp(null);
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-[#faf8ff] via-[#f3efff] to-[#eef2ff]">
        <div className="glass-card max-w-xs w-full p-5 text-center space-y-2.5 animate-fade-in-up">
          <img
            src="/logo.png"
            alt="Logo Tata Cell"
            className="w-11 h-11 rounded-xl object-cover mx-auto border border-violet-100 shadow-sm"
          />
          <p className="text-xs font-semibold text-slate-700">
            Memeriksa sesi Owner TATA CELL...
          </p>
        </div>
      </div>
    );
  }

  if (session?.user) {
    return renderApp({
      email: session.user.email || "Owner",
      isOfflineSession: false,
    });
  }

  if (offlineEmail && typeof navigator !== "undefined" && !navigator.onLine) {
    return renderApp({
      email: offlineEmail,
      isOfflineSession: true,
    });
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-violet-300/35 blur-3xl" />
        <div className="absolute top-1/3 -right-24 w-80 h-80 rounded-full bg-purple-200/40 blur-3xl" />
        <div className="absolute -bottom-20 left-1/3 w-96 h-96 rounded-full bg-indigo-200/30 blur-3xl" />
      </div>

      <div className="glass-card max-w-sm w-full p-5 sm:p-6 space-y-4 animate-fade-in-up">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Logo Tata Cell"
            className="w-11 h-11 rounded-xl object-cover border border-violet-100 shadow-sm shrink-0"
          />
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-800">
              TATA CELL
            </h1>
            <p className="text-[11px] font-semibold text-violet-700 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Login Owner Supabase Cloud
            </p>
          </div>
        </div>

        {typeof navigator !== "undefined" && !navigator.onLine && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/85 p-2.5 text-[11px] text-amber-800 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Perangkat sedang offline dan tidak ada sesi tersimpan. Hubungkan
              internet untuk masuk.
            </span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-3">
          <div>
            <label
              htmlFor="auth-email"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Email Owner
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@tatacell.id"
              className="glass-input"
              required
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-[11px] font-semibold text-slate-600 mb-1"
            >
              Kata Sandi
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="glass-input pr-11"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword
                    ? "Sembunyikan kata sandi"
                    : "Tampilkan kata sandi"
                }
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-violet-700 hover:bg-violet-50 transition-colors cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Remember Me checkbox */}
          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-violet-50/60 border border-violet-100/90 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => handleToggleRememberMe(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0 cursor-pointer"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-800 leading-tight">
                Ingat Saya
              </span>
              <span className="block text-[10px] text-slate-500 mt-0.5">
                {rememberMe
                  ? "Tetap masuk di perangkat ini"
                  : "Keluar otomatis saat browser ditutup"}
              </span>
            </span>
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50/85 px-3 py-2 text-xs text-rose-700 flex items-start gap-2"
            >
              <Lock
                className="w-3.5 h-3.5 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            {submitting ? "Memverifikasi..." : "Masuk ke Kasir"}
          </button>
        </form>

        <p className="text-[10px] text-center text-slate-400">
          Dilindungi Row-Level Security PostgreSQL • Sesi tersimpan sesuai opsi
          Ingat Saya
        </p>
      </div>
    </div>
  );
}
