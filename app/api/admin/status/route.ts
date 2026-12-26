import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { getAdminSessionFromRequest, isAdminConfigured } from "@/app/lib/admin-auth";
import { GitHubStorageError } from "@/app/lib/github-store";

export async function GET(req: NextRequest) {
  try {
    const isConfigured = await isAdminConfigured();
    if (!isConfigured) {
      return NextResponse.json(
        { isConfigured: false, isAuthenticated: false },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const session = await getAdminSessionFromRequest(req);
    return NextResponse.json(
      {
        isConfigured: true,
        isAuthenticated: session !== null,
        loginId: session ? session.loginId : undefined,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof GitHubStorageError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status === 400 ? 400 : 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("[API /api/admin/status] Error:", err);
    return NextResponse.json(
      { error: "Unable to check admin status." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
