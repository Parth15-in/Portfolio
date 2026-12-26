import { NextRequest, NextResponse } from "next/server";
import { getAdminSessionFromRequest, isAdminConfigured } from "@/app/lib/admin-auth";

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
    console.error("[API /api/admin/status] Error:", err);
    return NextResponse.json(
      { error: "Unable to check admin status." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
