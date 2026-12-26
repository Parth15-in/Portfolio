import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import {
  ADMIN_COOKIE_NAME,
  isAdminConfigured,
  verifySessionToken,
} from "@/app/lib/admin-auth";
import { getResumeMetadata, type ResumeMetadata } from "@/app/lib/resume-store";
import AdminPortal, { type AdminInitialState } from "./AdminPortal";

export const metadata: Metadata = {
  title: "Admin — Resume Manager | Parth's Portfolio",
  description: "Private admin portal for managing the live portfolio resume PDF.",
  robots: { index: false, follow: false },
};

async function AdminEntry() {
  const configured = await isAdminConfigured();
  let initialState: AdminInitialState = {
    isConfigured: configured,
    isAuthenticated: false,
  };
  let initialResume: (ResumeMetadata & { previewUrl: string; downloadUrl: string }) | null = null;

  if (configured) {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    const session = await verifySessionToken(token);

    if (session) {
      initialState = {
        isConfigured: true,
        isAuthenticated: true,
        loginId: session.loginId,
      };

      try {
        const meta = await getResumeMetadata();
        initialResume = {
          ...meta,
          previewUrl: `/api/resume?v=${meta.version}`,
          downloadUrl: `/api/resume?download=1&v=${meta.version}`,
        };
      } catch {
        initialResume = null;
      }
    }
  }

  return <AdminPortal initialState={initialState} initialResume={initialResume} />;
}

function AdminLoadingFallback() {
  return (
    <div
      className="min-h-screen flex items-center justify-center px-6"
      style={{ background: "var(--bg)" }}
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <div
          className="h-9 w-9 rounded-full border-2 border-slate-200 animate-spin"
          style={{ borderTopColor: "var(--accent)" }}
        />
        <p className="text-sm font-medium" style={{ color: "var(--muted)" }}>
          Loading admin portal…
        </p>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminLoadingFallback />}>
      <AdminEntry />
    </Suspense>
  );
}
