import { NextRequest, NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/app/lib/admin-auth";
import { GitHubStorageError } from "@/app/lib/github-store";
import {
  PUBLIC_DOWNLOAD_FILENAME,
  ResumeValidationError,
  getActiveResumeBuffer,
  saveNewResume,
} from "@/app/lib/resume-store";

export async function GET(req: NextRequest) {
  try {
    const isDownload = req.nextUrl.searchParams.get("download") === "1";
    const { buffer, metadata } = await getActiveResumeBuffer();
    const disposition = isDownload ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${PUBLIC_DOWNLOAD_FILENAME}"`,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
        "X-Resume-Version": metadata.version,
      },
    });
  } catch (err) {
    console.error("[API GET /api/resume] Error:", err);
    return NextResponse.json(
      { error: "Resume PDF is currently unavailable." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAdminSessionFromRequest(req);
    if (!session) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in to update the resume." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a PDF file to upload." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const metadata = await saveNewResume(buffer, file.name, file.type);

    return NextResponse.json(
      {
        success: true,
        resume: {
          ...metadata,
          previewUrl: `/api/resume?v=${metadata.version}`,
          downloadUrl: `/api/resume?download=1&v=${metadata.version}`,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof ResumeValidationError) {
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

    console.error("[API POST /api/resume] Error:", err);
    return NextResponse.json(
      { error: "Failed to save the uploaded resume PDF." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
