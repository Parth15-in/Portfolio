import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  checkLoginRateLimit,
  clearFailedLogins,
  createSessionToken,
  getClientIp,
  getSessionCookieOptions,
  recordFailedLogin,
  verifyAdminCredentials,
} from "@/app/lib/admin-auth";
import { GitHubStorageError } from "@/app/lib/github-store";

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rateLimit = checkLoginRateLimit(ip);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed login attempts. Please wait ${Math.ceil(
            (rateLimit.retryAfterSeconds ?? 60) / 60
          )} minute(s) and try again.`,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(rateLimit.retryAfterSeconds ?? 60),
          },
        }
      );
    }

    let body: { loginId?: unknown; password?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const loginId = typeof body.loginId === "string" ? body.loginId : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!loginId.trim() || !password) {
      return NextResponse.json(
        { error: "Please enter both your Login ID and password." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await verifyAdminCredentials(loginId, password);

    if (result.notConfigured) {
      return NextResponse.json(
        { error: "Admin account has not been set up yet." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!result.ok || !result.loginId) {
      recordFailedLogin(ip);
      return NextResponse.json(
        { error: "Invalid Login ID or password." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    clearFailedLogins(ip);
    const token = await createSessionToken(result.loginId);

    const response = NextResponse.json(
      {
        success: true,
        isConfigured: true,
        isAuthenticated: true,
        loginId: result.loginId,
      },
      { headers: { "Cache-Control": "no-store" } }
    );

    response.cookies.set(ADMIN_COOKIE_NAME, token, getSessionCookieOptions(req));
    return response;
  } catch (err) {
    if (err instanceof GitHubStorageError) {
      return NextResponse.json(
        { error: err.message },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("[API /api/admin/login] Error:", err);
    return NextResponse.json(
      { error: "Login failed. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
