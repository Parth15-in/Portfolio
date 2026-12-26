"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  FileText,
  UploadCloud,
  Download,
  ExternalLink,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ArrowLeft,
  X,
  Info,
  Sparkles,
} from "lucide-react";

export interface AdminInitialState {
  isConfigured: boolean;
  isAuthenticated: boolean;
  loginId?: string;
}

export interface ResumeInfo {
  originalName: string;
  downloadName: string;
  sizeBytes: number;
  updatedAt: string;
  version: string;
  isCustomUpload: boolean;
  storage?: "github" | "local";
  commitSha?: string;
  commitUrl?: string;
  previewUrl: string;
  downloadUrl: string;
}

const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function AdminPortal({
  initialState,
  initialResume,
}: {
  initialState: AdminInitialState;
  initialResume: ResumeInfo | null;
}) {
  const [isConfigured, setIsConfigured] = useState(initialState.isConfigured);
  const [isAuthenticated, setIsAuthenticated] = useState(initialState.isAuthenticated);
  const [currentLoginId, setCurrentLoginId] = useState(initialState.loginId || "");
  const [resume, setResume] = useState<ResumeInfo | null>(initialResume);

  // Setup state
  const [setupId, setSetupId] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupConfirmPassword, setSetupConfirmPassword] = useState("");
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [setupAcknowledged, setSetupAcknowledged] = useState(false);
  const [setupSubmitting, setSetupSubmitting] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Login state
  const [loginId, setLoginId] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Upload & dashboard state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFileUrl, setSelectedFileUrl] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"live" | "staged">("live");
  const [previewKey, setPreviewKey] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanup blob preview URL
  useEffect(() => {
    return () => {
      if (selectedFileUrl) {
        URL.revokeObjectURL(selectedFileUrl);
      }
    };
  }, [selectedFileUrl]);

  const fetchResumeMeta = useCallback(async () => {
    setResumeLoading(true);
    try {
      const res = await fetch("/api/resume/meta", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as ResumeInfo;
        setResume(data);
        setPreviewKey((k) => k + 1);
      }
    } catch {
      // Non-fatal UI error
    } finally {
      setResumeLoading(false);
    }
  }, []);

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null);
    setSelectedFileUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewMode("live");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const handleFileSelection = useCallback(
    (file: File | null) => {
      setUploadError(null);
      setUploadSuccess(null);
      if (!file) return;

      const isPdf =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        setUploadError("Only PDF files (.pdf) are allowed.");
        return;
      }

      if (file.size === 0) {
        setUploadError("The selected file is empty.");
        return;
      }

      if (file.size > MAX_SIZE_BYTES) {
        setUploadError("Resume PDF must be 10 MB or smaller.");
        return;
      }

      setSelectedFileUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setSelectedFile(file);
      setPreviewMode("staged");
    },
    []
  );

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);

    if (setupId.trim().length < 3) {
      setSetupError("Login ID must be at least 3 characters.");
      return;
    }
    if (setupPassword.length < 8) {
      setSetupError("Password must be at least 8 characters.");
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setSetupError("Passwords do not match.");
      return;
    }
    if (!setupAcknowledged) {
      setSetupError("Please confirm that you understand setup can only be done once.");
      return;
    }

    setSetupSubmitting(true);
    try {
      const res = await fetch("/api/admin/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginId: setupId.trim(),
          password: setupPassword,
          confirmPassword: setupConfirmPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 403) {
          // Account was already created elsewhere — switch permanently to login screen
          setIsConfigured(true);
          setIsAuthenticated(false);
          setLoginError("Admin account has already been created. Please sign in.");
          return;
        }
        setSetupError(data.error || "Failed to create admin account.");
        return;
      }

      setIsConfigured(true);
      setIsAuthenticated(true);
      setCurrentLoginId(data.loginId || setupId.trim());
      setSetupPassword("");
      setSetupConfirmPassword("");
      await fetchResumeMeta();
    } catch {
      setSetupError("Network error. Please try again.");
    } finally {
      setSetupSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!loginId.trim() || !loginPassword) {
      setLoginError("Please enter your Login ID and password.");
      return;
    }

    setLoginSubmitting(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginId: loginId.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setLoginError(data.error || "Invalid Login ID or password.");
        return;
      }

      setIsConfigured(true);
      setIsAuthenticated(true);
      setCurrentLoginId(data.loginId || loginId.trim());
      setLoginPassword("");
      await fetchResumeMeta();
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleUploadSubmit = async () => {
    if (!selectedFile) return;

    setUploading(true);
    setUploadError(null);
    setUploadSuccess(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/resume", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (res.status === 401) {
        setIsAuthenticated(false);
        setLoginError("Your session expired. Please sign in again.");
        return;
      }

      if (!res.ok) {
        setUploadError(data.error || "Failed to upload resume PDF.");
        return;
      }

      const updatedResume = data.resume as ResumeInfo;
      setResume(updatedResume);
      clearSelectedFile();
      setPreviewMode("live");
      setPreviewKey((k) => k + 1);
      setUploadSuccess(
        updatedResume.storage === "github"
          ? "Resume committed to GitHub! Live downloads now serve the new PDF, and Vercel will finish auto-redeploying in ~30–60s."
          : "Resume updated! The Download Resume button on your main portfolio now serves this PDF."
      );
    } catch {
      setUploadError("Network error while uploading. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      clearSelectedFile();
      setIsAuthenticated(false);
      setCurrentLoginId("");
      setLoginPassword("");
      setLoginError(null);
      setUploadSuccess(null);
      setUploadError(null);
      setLoggingOut(false);
    }
  };

  // ── Background decoration for Setup & Login screens ──────────────────────
  if (!isConfigured || !isAuthenticated) {
    return (
      <div
        className="min-h-screen relative flex flex-col items-center justify-center px-4 py-8 sm:py-12 overflow-x-hidden overflow-y-auto"
        style={{ background: "var(--bg)" }}
      >
        {/* Subtle dot grid */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(37,99,235,0.06) 1px, transparent 0)",
            backgroundSize: "36px 36px",
          }}
          aria-hidden="true"
        />
        {/* Ambient blob */}
        <div
          className="absolute top-0 right-0 pointer-events-none"
          style={{
            width: 520,
            height: 520,
            borderRadius: "50%",
            background:
              "radial-gradient(circle, rgba(99,102,241,0.09) 0%, transparent 70%)",
            transform: "translate(25%, -25%)",
          }}
          aria-hidden="true"
        />

        <div className="relative w-full max-w-md z-10">
          {/* Brand header */}
          <div className="flex flex-col items-center text-center mb-7">
            <Link
              href="/"
              className="text-xl font-extrabold tracking-tight mb-3"
              style={{ color: "var(--navy)", letterSpacing: "-0.02em" }}
            >
              PARTH<span style={{ color: "var(--accent)" }}>.</span>
            </Link>
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold"
              style={{
                background: isConfigured ? "var(--accent-soft)" : "#FEF3C7",
                color: isConfigured ? "var(--accent)" : "#B45309",
                border: isConfigured
                  ? "1px solid rgba(37,99,235,0.18)"
                  : "1px solid #FDE68A",
              }}
            >
              {isConfigured ? <Lock size={12} /> : <ShieldCheck size={12} />}
              {isConfigured ? "Admin Sign In" : "One-Time Account Setup"}
            </span>
          </div>

          <div
            className="rounded-2xl p-5 sm:p-8"
            style={{
              background: "var(--card)",
              border: "1px solid var(--line)",
              boxShadow: "0 18px 45px -16px rgba(15,23,42,0.12)",
            }}
          >
            {!isConfigured ? (
              <>
                <h1
                  className="text-2xl font-bold mb-2"
                  style={{ color: "var(--navy)", letterSpacing: "-0.02em" }}
                >
                  Create your admin account
                </h1>
                <p className="text-sm mb-5" style={{ color: "var(--muted)" }}>
                  Set up the single Login ID and password used to manage your portfolio
                  resume PDF.
                </p>

                <div
                  className="flex items-start gap-2.5 rounded-xl p-3.5 mb-6 text-xs leading-relaxed"
                  style={{
                    background: "#FFFBEB",
                    border: "1px solid #FDE68A",
                    color: "#92400E",
                  }}
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    <strong>One-time only:</strong> Once this account is created, the
                    &ldquo;Create Account&rdquo; option will be{" "}
                    <strong>permanently removed</strong> and only the login screen will
                    remain.
                  </span>
                </div>

                {setupError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl px-3.5 py-3 mb-5 text-sm font-medium"
                    style={{
                      background: "#FEF2F2",
                      border: "1px solid #FECACA",
                      color: "#B91C1C",
                    }}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <span>{setupError}</span>
                  </div>
                )}

                <form onSubmit={handleSetupSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="setup-login-id"
                      className="block text-xs font-semibold uppercase tracking-wide mb-1.5"
                      style={{ color: "var(--navy)" }}
                    >
                      Login ID
                    </label>
                    <input
                      id="setup-login-id"
                      type="text"
                      autoComplete="username"
                      required
                      value={setupId}
                      onChange={(e) => setSetupId(e.target.value)}
                      placeholder="e.g. parth-admin"
                      className="w-full rounded-xl px-3.5 py-3 sm:py-2.5 text-base sm:text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30"
                      style={{
                        background: "var(--bg)",
                        border: "1px solid var(--line)",
                        color: "var(--navy)",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setup-password"
                      className="block text-xs font-semibold uppercase tracking-wide mb-1.5"
                      style={{ color: "var(--navy)" }}
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showSetupPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="w-full rounded-xl px-3.5 py-3 sm:py-2.5 pr-12 text-base sm:text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30"
                        style={{
                          background: "var(--bg)",
                          border: "1px solid var(--line)",
                          color: "var(--navy)",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSetupPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-400 hover:text-slate-700"
                        aria-label={showSetupPassword ? "Hide password" : "Show password"}
                      >
                        {showSetupPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-confirm-password"
                      className="block text-xs font-semibold uppercase tracking-wide mb-1.5"
                      style={{ color: "var(--navy)" }}
                    >
                      Confirm Password
                    </label>
                    <input
                      id="setup-confirm-password"
                      type={showSetupPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={setupConfirmPassword}
                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full rounded-xl px-3.5 py-3 sm:py-2.5 text-base sm:text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30"
                      style={{
                        background: "var(--bg)",
                        border: "1px solid var(--line)",
                        color: "var(--navy)",
                      }}
                    />
                    {setupConfirmPassword.length > 0 && (
                      <p
                        className="mt-1.5 text-xs font-medium"
                        style={{
                          color:
                            setupPassword === setupConfirmPassword
                              ? "#059669"
                              : "#DC2626",
                        }}
                      >
                        {setupPassword === setupConfirmPassword
                          ? "Passwords match"
                          : "Passwords do not match"}
                      </p>
                    )}
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={setupAcknowledged}
                      onChange={(e) => setSetupAcknowledged(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600"
                    />
                    <span className="text-xs leading-relaxed" style={{ color: "var(--muted)" }}>
                      I have saved my Login ID and password and understand that account
                      creation will be permanently locked after this step.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={setupSubmitting}
                    className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:brightness-105 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    style={{
                      background: "var(--accent)",
                      boxShadow: "0 4px 16px rgba(37,99,235,0.28)",
                    }}
                  >
                    {setupSubmitting ? (
                      <>
                        <RefreshCw size={15} className="animate-spin" />
                        Creating Account…
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={16} />
                        Create Account &amp; Lock Setup
                      </>
                    )}
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1
                  className="text-2xl font-bold mb-2"
                  style={{ color: "var(--navy)", letterSpacing: "-0.02em" }}
                >
                  Admin Login
                </h1>
                <p className="text-sm mb-6" style={{ color: "var(--muted)" }}>
                  Sign in to view and update your live portfolio resume PDF.
                </p>

                {loginError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl px-3.5 py-3 mb-5 text-sm font-medium"
                    style={{
                      background: "#FEF2F2",
                      border: "1px solid #FECACA",
                      color: "#B91C1C",
                    }}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <span>{loginError}</span>
                  </div>
                )}

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-id"
                      className="block text-xs font-semibold uppercase tracking-wide mb-1.5"
                      style={{ color: "var(--navy)" }}
                    >
                      Login ID
                    </label>
                    <input
                      id="login-id"
                      type="text"
                      autoComplete="username"
                      required
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
                      placeholder="Enter your Login ID"
                      className="w-full rounded-xl px-3.5 py-3 sm:py-2.5 text-base sm:text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30"
                      style={{
                        background: "var(--bg)",
                        border: "1px solid var(--line)",
                        color: "var(--navy)",
                      }}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold uppercase tracking-wide mb-1.5"
                      style={{ color: "var(--navy)" }}
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showLoginPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-xl px-3.5 py-3 sm:py-2.5 pr-12 text-base sm:text-sm outline-none transition-all focus:ring-2 focus:ring-blue-500/30"
                        style={{
                          background: "var(--bg)",
                          border: "1px solid var(--line)",
                          color: "var(--navy)",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-400 hover:text-slate-700"
                        aria-label={showLoginPassword ? "Hide password" : "Show password"}
                      >
                        {showLoginPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loginSubmitting}
                    className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-all duration-200 hover:brightness-105 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer mt-2"
                    style={{
                      background: "var(--accent)",
                      boxShadow: "0 4px 16px rgba(37,99,235,0.28)",
                    }}
                  >
                    {loginSubmitting ? (
                      <>
                        <RefreshCw size={15} className="animate-spin" />
                        Signing In…
                      </>
                    ) : (
                      <>
                        <Lock size={15} />
                        Sign In
                      </>
                    )}
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="text-center mt-6">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold transition-colors hover:text-blue-600"
              style={{ color: "var(--muted)" }}
            >
              <ArrowLeft size={13} />
              Back to Portfolio
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Authenticated Admin Dashboard ─────────────────────────────────────────
  const livePreviewUrl = resume
    ? `${resume.previewUrl}&r=${previewKey}`
    : `/api/resume?r=${previewKey}`;
  const activePreviewUrl =
    previewMode === "staged" && selectedFileUrl ? selectedFileUrl : livePreviewUrl;

  return (
    <div
      className="min-h-screen flex flex-col overflow-x-hidden"
      style={{ background: "var(--bg)" }}
    >
      {/* Top Navbar */}
      <header
        className="sticky top-0 z-30"
        style={{
          background: "rgba(255,255,255,0.92)",
          backdropFilter: "blur(12px)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div
          className="mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4"
          style={{ maxWidth: 1320 }}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/"
              className="text-base sm:text-lg font-extrabold tracking-tight shrink-0"
              style={{ color: "var(--navy)", letterSpacing: "-0.02em" }}
            >
              PARTH<span style={{ color: "var(--accent)" }}>.</span>
            </Link>
            <span className="text-slate-300 select-none">/</span>
            <span
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-xs font-semibold min-w-0 truncate"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <ShieldCheck size={12} className="shrink-0" />
              <span className="sm:hidden">Admin</span>
              <span className="hidden sm:inline">Admin Resume Manager</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {currentLoginId && (
              <span
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium"
                style={{
                  background: "var(--bg)",
                  border: "1px solid var(--line)",
                  color: "var(--muted)",
                }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: "#10B981" }}
                />
                {currentLoginId}
              </span>
            )}
            <Link
              href="/"
              aria-label="View Portfolio"
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] px-2.5 sm:px-3 py-2 rounded-lg text-xs font-semibold transition-colors hover:bg-slate-100"
              style={{
                color: "var(--navy)",
                border: "1px solid var(--line)",
                background: "var(--card)",
              }}
            >
              <ExternalLink size={14} />
              <span className="hidden sm:inline">View Portfolio</span>
            </Link>
            <button
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Logout"
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] px-2.5 sm:px-3 py-2 rounded-lg text-xs font-semibold transition-colors hover:bg-red-50 hover:text-red-600 hover:border-red-200 cursor-pointer disabled:opacity-60"
              style={{
                color: "var(--muted)",
                border: "1px solid var(--line)",
                background: "var(--card)",
              }}
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className="flex-1 mx-auto w-full px-3 sm:px-6 py-5 sm:py-7"
        style={{ maxWidth: 1320 }}
      >
        <div className="mb-5 sm:mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1
              className="text-xl sm:text-3xl font-bold"
              style={{ color: "var(--navy)", letterSpacing: "-0.02em" }}
            >
              Resume Management
            </h1>
            {currentLoginId && (
              <span
                className="inline-flex md:hidden items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium max-w-full"
                style={{
                  background: "var(--card)",
                  border: "1px solid var(--line)",
                  color: "var(--muted)",
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ background: "#10B981" }}
                />
                <span className="truncate">{currentLoginId}</span>
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm mt-1 leading-relaxed" style={{ color: "var(--muted)" }}>
            Preview your active resume PDF and upload a replacement anytime. Changes go
            live immediately on your portfolio&apos;s Download Resume buttons.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
          {/* ── LEFT COLUMN: Status & Upload Controls ── */}
          <div className="lg:col-span-5 flex flex-col gap-4 sm:gap-5 min-w-0">
            {/* Current Live Resume Card */}
            <section
              className="rounded-2xl p-4 sm:p-6"
              style={{
                background: "var(--card)",
                border: "1px solid var(--line)",
                boxShadow: "0 4px 20px -10px rgba(15,23,42,0.08)",
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-4">
                <h2 className="text-base font-bold" style={{ color: "var(--navy)" }}>
                  Current Live Resume
                </h2>
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
                  style={{
                    background: "#ECFDF5",
                    color: "#047857",
                    border: "1px solid #A7F3D0",
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: "#10B981" }}
                  />
                  Live on Site
                </span>
              </div>

              {resume ? (
                <>
                  <div
                    className="flex items-start gap-3.5 rounded-xl p-4 mb-4"
                    style={{
                      background: "var(--bg)",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <div
                      className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        background: "var(--accent-soft)",
                        color: "var(--accent)",
                      }}
                    >
                      <FileText size={21} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-semibold truncate"
                        style={{ color: "var(--navy)" }}
                        title={resume.originalName}
                      >
                        {resume.originalName}
                      </p>
                      <div
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs"
                        style={{ color: "var(--muted)" }}
                      >
                        <span>{formatBytes(resume.sizeBytes)}</span>
                        <span>•</span>
                        <span>Updated {formatDate(resume.updatedAt)}</span>
                      </div>
                      <p
                        className="mt-1.5 text-[11px] font-medium"
                        style={{ color: "var(--muted)" }}
                      >
                        {resume.storage === "github" && resume.commitUrl ? (
                          <>
                            Synced to GitHub ·{" "}
                            <a
                              href={resume.commitUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline hover:text-blue-600"
                            >
                              Commit {resume.commitSha?.slice(0, 7) || "history"}
                            </a>
                          </>
                        ) : resume.isCustomUpload ? (
                          "Uploaded via Admin Portal"
                        ) : (
                          "Default resume from public/Parth_Patel_Resume.pdf"
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <a
                      href={resume.downloadUrl}
                      className="inline-flex items-center justify-center gap-1.5 flex-1 min-h-[42px] px-4 py-2.5 rounded-xl text-xs font-semibold transition-all hover:brightness-105"
                      style={{
                        background: "var(--accent)",
                        color: "#fff",
                        boxShadow: "0 2px 10px rgba(37,99,235,0.25)",
                      }}
                    >
                      <Download size={14} />
                      Download Live PDF
                    </a>
                    <a
                      href={livePreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors hover:bg-slate-50"
                      style={{
                        background: "var(--card)",
                        color: "var(--navy)",
                        border: "1px solid var(--line)",
                      }}
                    >
                      <ExternalLink size={14} />
                      Open Tab
                    </a>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3 py-3">
                  <p className="text-sm" style={{ color: "var(--muted)" }}>
                    {resumeLoading
                      ? "Loading current resume details…"
                      : "No resume file found yet. Upload your first PDF below."}
                  </p>
                  <button
                    onClick={fetchResumeMeta}
                    className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"
                    style={{ color: "var(--muted)" }}
                    aria-label="Reload resume info"
                  >
                    <RefreshCw size={15} className={resumeLoading ? "animate-spin" : ""} />
                  </button>
                </div>
              )}
            </section>

            {/* Upload / Update Resume Card */}
            <section
              className="rounded-2xl p-4 sm:p-6"
              style={{
                background: "var(--card)",
                border: "1px solid var(--line)",
                boxShadow: "0 4px 20px -10px rgba(15,23,42,0.08)",
              }}
            >
              <h2 className="text-base font-bold mb-1" style={{ color: "var(--navy)" }}>
                Update Resume PDF
              </h2>
              <p className="text-xs mb-4" style={{ color: "var(--muted)" }}>
                Select a new PDF (max 10 MB) to preview and replace your live resume.
              </p>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0] ?? null;
                  handleFileSelection(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="rounded-xl border-2 border-dashed px-4 py-6 sm:px-5 sm:py-7 text-center transition-all cursor-pointer select-none"
                style={{
                  borderColor: isDragging ? "var(--accent)" : "#CBD5E1",
                  background: isDragging ? "var(--accent-soft)" : "var(--bg)",
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    handleFileSelection(file);
                  }}
                />
                <div
                  className="mx-auto mb-3 h-11 w-11 rounded-full flex items-center justify-center"
                  style={{
                    background: isDragging ? "#fff" : "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  <UploadCloud size={22} />
                </div>
                <p className="text-sm font-semibold" style={{ color: "var(--navy)" }}>
                  {isDragging ? (
                    "Drop your PDF here"
                  ) : (
                    <>
                      <span className="sm:hidden">Tap to choose your resume PDF</span>
                      <span className="hidden sm:inline">Click to choose PDF or drag &amp; drop</span>
                    </>
                  )}
                </p>
                <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                  PDF format only · Up to 10 MB
                </p>
              </div>

              {/* Staged File Preview Summary */}
              {selectedFile && (
                <div
                  className="mt-4 flex items-center gap-3 rounded-xl px-3.5 py-3"
                  style={{
                    background: "#EFF6FF",
                    border: "1px solid #BFDBFE",
                  }}
                >
                  <FileText size={18} className="shrink-0 text-blue-600" />
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-xs font-semibold truncate"
                      style={{ color: "var(--navy)" }}
                    >
                      {selectedFile.name}
                    </p>
                    <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                      {formatBytes(selectedFile.size)} · Ready to publish
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedFile}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-800 cursor-pointer"
                    aria-label="Remove selected file"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              {/* Feedback Banners */}
              {uploadError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs font-medium"
                  style={{
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    color: "#B91C1C",
                  }}
                >
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              {uploadSuccess && (
                <div
                  role="status"
                  className="mt-4 flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs font-medium"
                  style={{
                    background: "#ECFDF5",
                    border: "1px solid #A7F3D0",
                    color: "#065F46",
                  }}
                >
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                  <span>{uploadSuccess}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleUploadSubmit}
                disabled={!selectedFile || uploading}
                className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                style={{
                  background: "var(--accent)",
                  boxShadow: selectedFile ? "0 4px 16px rgba(37,99,235,0.28)" : "none",
                }}
              >
                {uploading ? (
                  <>
                    <RefreshCw size={15} className="animate-spin" />
                    Publishing New Resume…
                  </>
                ) : (
                  <>
                    <UploadCloud size={16} />
                    Upload &amp; Update Live Resume
                  </>
                )}
              </button>
            </section>

            {/* Helpful note */}
            <div
              className="rounded-2xl p-4 flex items-start gap-3 text-xs leading-relaxed"
              style={{
                background: "var(--card)",
                border: "1px solid var(--line)",
                color: "var(--muted)",
              }}
            >
              <Info size={16} className="shrink-0 mt-0.5 text-blue-600" />
              <div>
                <p className="font-semibold mb-0.5" style={{ color: "var(--navy)" }}>
                  Automatic Main Screen Sync
                </p>
                <p>
                  Visitors clicking <strong>Download Resume</strong> in the hero section
                  or navigation bar always receive the latest PDF as{" "}
                  <code className="font-mono text-[11px] bg-slate-100 px-1 py-0.5 rounded">
                    Parth_Patel_Resume.pdf
                  </code>
                  . To also refresh the AI chatbot&apos;s indexed resume knowledge, run{" "}
                  <code className="font-mono text-[11px] bg-slate-100 px-1 py-0.5 rounded">
                    npm run ingest
                  </code>
                  .
                </p>
              </div>
            </div>
          </div>

          {/* ── RIGHT COLUMN: Embedded PDF Preview ── */}
          <section
            className="lg:col-span-7 rounded-2xl overflow-hidden flex flex-col min-w-0"
            style={{
              background: "var(--card)",
              border: "1px solid var(--line)",
              boxShadow: "0 4px 20px -10px rgba(15,23,42,0.08)",
            }}
          >
            {/* Preview Toolbar */}
            <div
              className="px-3 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
              style={{
                borderBottom: "1px solid var(--line)",
                background: "#F8FAFC",
              }}
            >
              <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setPreviewMode("live")}
                  className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none px-3 py-2 sm:py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer"
                  style={{
                    background: previewMode === "live" ? "var(--accent)" : "transparent",
                    color: previewMode === "live" ? "#fff" : "var(--muted)",
                  }}
                >
                  <FileText size={13} />
                  <span>Current Live PDF</span>
                </button>
                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => setPreviewMode("staged")}
                    className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none px-3 py-2 sm:py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer"
                    style={{
                      background:
                        previewMode === "staged" ? "var(--indigo)" : "transparent",
                      color: previewMode === "staged" ? "#fff" : "var(--muted)",
                    }}
                  >
                    <Sparkles size={13} />
                    <span>New PDF</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {previewMode === "live" && (
                  <button
                    type="button"
                    onClick={fetchResumeMeta}
                    className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-lg text-xs font-medium transition-colors hover:bg-white cursor-pointer"
                    style={{
                      color: "var(--muted)",
                      border: "1px solid var(--line)",
                    }}
                    title="Refresh live preview"
                  >
                    <RefreshCw
                      size={13}
                      className={resumeLoading ? "animate-spin" : ""}
                    />
                    Refresh
                  </button>
                )}
                <a
                  href={activePreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-2 sm:py-1.5 rounded-lg text-xs font-medium transition-colors hover:bg-white"
                  style={{
                    color: "var(--navy)",
                    border: "1px solid var(--line)",
                  }}
                >
                  <ExternalLink size={13} />
                  Fullscreen
                </a>
              </div>
            </div>

            {/* Mobile helper bar (some phone browsers limit inline PDF iframe scrolling) */}
            {(resume || selectedFileUrl) && (
              <div
                className="md:hidden px-3 py-2.5 flex items-center justify-between gap-2 text-[11px]"
                style={{
                  background: "#EFF6FF",
                  borderBottom: "1px solid #DBEAFE",
                  color: "#1E40AF",
                }}
              >
                <span className="leading-snug">
                  Preview cut off on mobile? Open full PDF viewer.
                </span>
                <a
                  href={activePreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold text-white"
                  style={{ background: "var(--accent)" }}
                >
                  <ExternalLink size={11} />
                  Open
                </a>
              </div>
            )}

            {/* PDF Viewer Frame */}
            <div className="relative flex-1 bg-slate-100 h-[440px] sm:h-[580px] lg:h-[680px]">
              {resume || selectedFileUrl ? (
                <iframe
                  key={previewMode === "staged" ? selectedFileUrl : livePreviewUrl}
                  src={activePreviewUrl}
                  title={
                    previewMode === "staged"
                      ? "Preview of newly selected resume PDF"
                      : "Preview of current live resume PDF"
                  }
                  className="w-full h-full border-0"
                />
              ) : (
                <div className="flex flex-col items-center justify-center h-full py-16 px-6 text-center">
                  <FileText size={36} className="text-slate-300 mb-3" />
                  <p className="text-sm font-semibold" style={{ color: "var(--navy)" }}>
                    No resume PDF to preview
                  </p>
                  <p className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                    Upload a PDF above to preview it here.
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
