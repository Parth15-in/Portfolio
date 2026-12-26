import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  AdminAlreadyExistsError,
  ValidationError,
  createAdminAccountOnce,
  createSessionToken,
  getSessionCookieOptions,
  isAdminConfigured,
} from "@/app/lib/admin-auth";
import { GitHubStorageError } from "@/app/lib/github-store";

export async function POST(req: NextRequest) {
  try {
    // Fast-fail before reading body if already configured
    if (await isAdminConfigured()) {
      return NextResponse.json(
        { error: "Admin account has already been created. Setup is permanently disabled." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    let body: { loginId?: unknown; password?: unknown; confirmPassword?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { loginId, password, confirmPassword } = body;

    if (typeof confirmPassword === "string" && password !== confirmPassword) {
      return NextResponse.json(
        { error: "Passwords do not match." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const created = await createAdminAccountOnce(
      typeof loginId === "string" ? loginId : "",
      typeof password === "string" ? password : ""
    );

    const token = await createSessionToken(created.loginId);
    const response = NextResponse.json(
      {
        success: true,
        isConfigured: true,
        isAuthenticated: true,
        loginId: created.loginId,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );

    response.cookies.set(ADMIN_COOKIE_NAME, token, getSessionCookieOptions(req));
    return response;
  } catch (err) {
    if (err instanceof AdminAlreadyExistsError) {
      return NextResponse.json(
        { error: err.message },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (err instanceof ValidationError) {
      return NextResponse.json(
        { error: err.message },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (err instanceof GitHubStorageError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status === 400 ? 400 : 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    console.error("[API /api/admin/setup] Error:", err);
    return NextResponse.json(
      { error: "Failed to create admin account." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
