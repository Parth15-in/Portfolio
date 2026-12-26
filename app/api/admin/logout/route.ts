import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, getClearedCookieOptions } from "@/app/lib/admin-auth";

export async function POST(req: NextRequest) {
  const response = NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(ADMIN_COOKIE_NAME, "", getClearedCookieOptions(req));
  return response;
}
