import { NextResponse } from "next/server";
import { getResumeMetadata } from "@/app/lib/resume-store";

export async function GET() {
  try {
    const metadata = await getResumeMetadata();
    return NextResponse.json(
      {
        ...metadata,
        previewUrl: `/api/resume?v=${metadata.version}`,
        downloadUrl: `/api/resume?download=1&v=${metadata.version}`,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[API GET /api/resume/meta] Error:", err);
    return NextResponse.json(
      { error: "Resume metadata is unavailable." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
}
