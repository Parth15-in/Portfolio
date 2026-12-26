import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { unstable_rethrow } from "next/navigation";
import {
  RESUME_META_GIST_FILENAME,
  commitResumePdfToGitHub,
  fetchResumePdfFromGitHub,
  isGitHubModeEnabled,
  isGitHubResumeEnabled,
  readSecretGistFile,
  writeSecretGistFile,
} from "./github-store";

export const MAX_RESUME_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const PUBLIC_DOWNLOAD_FILENAME = "Parth_Patel_Resume.pdf";

const RESUME_DATA_DIR = path.join(process.cwd(), "data", "resume");
const STORED_RESUME_PATH = path.join(RESUME_DATA_DIR, "current-resume.pdf");
const STORED_META_PATH = path.join(RESUME_DATA_DIR, "meta.json");
const FALLBACK_PUBLIC_RESUME_PATH = path.join(process.cwd(), "public", PUBLIC_DOWNLOAD_FILENAME);

export interface ResumeMetadata {
  originalName: string;
  downloadName: string;
  sizeBytes: number;
  updatedAt: string;
  version: string;
  isCustomUpload: boolean;
  storage: "github" | "local";
  commitSha?: string;
  commitUrl?: string;
}

export class ResumeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeValidationError";
  }
}

function sanitizePdfFilename(rawName: string): string {
  const base = path.basename(rawName || PUBLIC_DOWNLOAD_FILENAME).replace(/[^\w.\- ()]/g, "_").trim();
  if (!base) return PUBLIC_DOWNLOAD_FILENAME;
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

export function validatePdfBuffer(buffer: Buffer, fileName: string, mimeType: string): void {
  if (!buffer || buffer.length === 0) {
    throw new ResumeValidationError("The uploaded file is empty.");
  }

  if (buffer.length > MAX_RESUME_SIZE_BYTES) {
    throw new ResumeValidationError("Resume PDF must be 10 MB or smaller.");
  }

  const lowerName = (fileName || "").toLowerCase();
  const isPdfExtension = lowerName.endsWith(".pdf");
  const isPdfMime = mimeType === "application/pdf" || mimeType === "";

  if (!isPdfExtension && !isPdfMime) {
    throw new ResumeValidationError("Only PDF files (.pdf) are allowed.");
  }

  // Verify PDF magic header (%PDF-)
  const header = buffer.subarray(0, 5).toString("ascii");
  if (header !== "%PDF-") {
    throw new ResumeValidationError("Invalid PDF file. Please upload a valid PDF document.");
  }
}

async function tryStat(target: "custom" | "fallback") {
  try {
    return target === "custom"
      ? await fs.stat(STORED_RESUME_PATH)
      : await fs.stat(FALLBACK_PUBLIC_RESUME_PATH);
  } catch {
    return null;
  }
}

function parseGistResumeMeta(raw: string | null): ResumeMetadata | null {
  if (!raw || !raw.trim()) return null;
  try {
    const meta = JSON.parse(raw) as Partial<ResumeMetadata>;
    if (typeof meta.originalName !== "string" || typeof meta.version !== "string") {
      return null;
    }
    return {
      originalName: meta.originalName,
      downloadName: PUBLIC_DOWNLOAD_FILENAME,
      sizeBytes: typeof meta.sizeBytes === "number" ? meta.sizeBytes : 0,
      updatedAt: typeof meta.updatedAt === "string" ? meta.updatedAt : new Date().toISOString(),
      version: meta.version,
      isCustomUpload: true,
      storage: "github",
      commitSha: typeof meta.commitSha === "string" ? meta.commitSha : undefined,
      commitUrl: typeof meta.commitUrl === "string" ? meta.commitUrl : undefined,
    };
  } catch {
    return null;
  }
}

export async function getResumeMetadata(): Promise<ResumeMetadata> {
  // 1. In GitHub mode, read metadata from the Secret Gist if present
  if (isGitHubModeEnabled()) {
    try {
      const rawGistMeta = await readSecretGistFile(RESUME_META_GIST_FILENAME);
      const parsed = parseGistResumeMeta(rawGistMeta);
      if (parsed) {
        return parsed;
      }
    } catch (err) {
      unstable_rethrow(err);
      console.warn("[resume-store] Could not read resume metadata from Secret Gist:", err);
    }
  }

  // 2. Local custom upload (dev / non-GitHub mode)
  const customStats = await tryStat("custom");
  if (customStats) {
    try {
      const raw = await fs.readFile(STORED_META_PATH, "utf-8");
      const meta = JSON.parse(raw) as Partial<ResumeMetadata>;
      return {
        originalName:
          typeof meta.originalName === "string" ? meta.originalName : PUBLIC_DOWNLOAD_FILENAME,
        downloadName: PUBLIC_DOWNLOAD_FILENAME,
        sizeBytes: customStats.size,
        updatedAt:
          typeof meta.updatedAt === "string" ? meta.updatedAt : customStats.mtime.toISOString(),
        version:
          typeof meta.version === "string" ? meta.version : String(Math.floor(customStats.mtimeMs)),
        isCustomUpload: true,
        storage: "local",
      };
    } catch {
      return {
        originalName: PUBLIC_DOWNLOAD_FILENAME,
        downloadName: PUBLIC_DOWNLOAD_FILENAME,
        sizeBytes: customStats.size,
        updatedAt: customStats.mtime.toISOString(),
        version: String(Math.floor(customStats.mtimeMs)),
        isCustomUpload: true,
        storage: "local",
      };
    }
  }

  // 3. Fallback to bundled public/Parth_Patel_Resume.pdf
  const fallbackStats = await tryStat("fallback");
  if (!fallbackStats) {
    throw new Error("No resume PDF is currently available.");
  }

  return {
    originalName: PUBLIC_DOWNLOAD_FILENAME,
    downloadName: PUBLIC_DOWNLOAD_FILENAME,
    sizeBytes: fallbackStats.size,
    updatedAt: fallbackStats.mtime.toISOString(),
    version: String(Math.floor(fallbackStats.mtimeMs)),
    isCustomUpload: false,
    storage: isGitHubResumeEnabled() ? "github" : "local",
  };
}

export async function getActiveResumeBuffer(): Promise<{
  buffer: Buffer;
  metadata: ResumeMetadata;
}> {
  const metadata = await getResumeMetadata();

  // In GitHub mode, fetch the newest committed PDF directly from GitHub
  // so updates are live immediately even while Vercel finishes redeploying
  if (isGitHubResumeEnabled()) {
    try {
      const ghBuffer = await fetchResumePdfFromGitHub();
      return {
        buffer: ghBuffer,
        metadata: {
          ...metadata,
          sizeBytes: ghBuffer.byteLength,
          storage: "github",
        },
      };
    } catch (err) {
      unstable_rethrow(err);
      console.warn("[resume-store] GitHub PDF fetch failed, falling back to bundled PDF:", err);
    }
  }

  const buffer =
    metadata.storage === "local" && metadata.isCustomUpload
      ? await fs.readFile(STORED_RESUME_PATH)
      : await fs.readFile(FALLBACK_PUBLIC_RESUME_PATH);
  return { buffer, metadata };
}

export async function saveNewResume(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<ResumeMetadata> {
  validatePdfBuffer(buffer, fileName, mimeType);

  const sanitizedOriginalName = sanitizePdfFilename(fileName);
  const updatedAt = new Date().toISOString();
  const version = crypto.randomBytes(6).toString("hex");

  // 1. GitHub mode: commit directly to repo so GitHub & Vercel stay synced
  if (isGitHubResumeEnabled()) {
    const commit = await commitResumePdfToGitHub(buffer, sanitizedOriginalName);

    const metadata: ResumeMetadata = {
      originalName: sanitizedOriginalName,
      downloadName: PUBLIC_DOWNLOAD_FILENAME,
      sizeBytes: buffer.length,
      updatedAt,
      version: commit.commitSha ? commit.commitSha.slice(0, 12) : version,
      isCustomUpload: true,
      storage: "github",
      commitSha: commit.commitSha || undefined,
      commitUrl: commit.commitUrl || undefined,
    };

    if (isGitHubModeEnabled()) {
      try {
        await writeSecretGistFile(
          RESUME_META_GIST_FILENAME,
          JSON.stringify(metadata, null, 2)
        );
      } catch (metaErr) {
        console.warn("[resume-store] Committed PDF to GitHub, but failed to save gist metadata:", metaErr);
      }
    }

    return metadata;
  }

  // 2. Local mode: atomic write to data/resume/ + sync copy to public/
  const metadata: ResumeMetadata = {
    originalName: sanitizedOriginalName,
    downloadName: PUBLIC_DOWNLOAD_FILENAME,
    sizeBytes: buffer.length,
    updatedAt,
    version,
    isCustomUpload: true,
    storage: "local",
  };

  await fs.mkdir(RESUME_DATA_DIR, { recursive: true });

  const tempPdfPath = path.join(RESUME_DATA_DIR, `.resume-${version}.tmp`);
  const tempMetaPath = path.join(RESUME_DATA_DIR, `.meta-${version}.tmp`);

  try {
    await fs.writeFile(tempPdfPath, buffer);
    await fs.rename(tempPdfPath, STORED_RESUME_PATH);

    await fs.writeFile(tempMetaPath, JSON.stringify(metadata, null, 2), "utf-8");
    await fs.rename(tempMetaPath, STORED_META_PATH);
  } catch (err) {
    await fs.unlink(tempPdfPath).catch(() => {});
    await fs.unlink(tempMetaPath).catch(() => {});
    throw err;
  }

  try {
    const tempPublicPath = path.join(
      process.cwd(),
      "public",
      `.resume-sync-${version}.tmp`
    );
    await fs.writeFile(tempPublicPath, buffer);
    await fs.rename(tempPublicPath, FALLBACK_PUBLIC_RESUME_PATH);
  } catch (syncErr) {
    console.warn("[resume-store] Could not sync public resume copy:", syncErr);
  }

  return metadata;
}
