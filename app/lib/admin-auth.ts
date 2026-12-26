import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { NextRequest } from "next/server";
import {
  AUTH_GIST_FILENAME,
  isGitHubModeEnabled,
  readSecretGistFile,
  writeSecretGistFile,
} from "./github-store";

export const ADMIN_COOKIE_NAME = "portfolio_admin_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const DATA_DIR = path.join(process.cwd(), "data");
const AUTH_FILE_PATH = path.join(DATA_DIR, "admin-auth.json");

const MIN_LOGIN_ID_LEN = 3;
const MAX_LOGIN_ID_LEN = 100;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 128;

// In-memory brute-force protection for login attempts
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const failedAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

export interface AdminRecord {
  loginId: string;
  passwordSalt: string;
  passwordHash: string;
  sessionSecret: string;
  createdAt: string;
}

export interface AdminSessionPayload {
  loginId: string;
  iat: number;
  exp: number;
}

export class AdminAlreadyExistsError extends Error {
  constructor() {
    super("Admin account has already been created. Setup is permanently disabled.");
    this.name = "AdminAlreadyExistsError";
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

function hashPassword(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, saltHex, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function normalizeLoginId(loginId: string): string {
  return loginId.trim();
}

export function validateCredentialsInput(loginId: unknown, password: unknown): {
  loginId: string;
  password: string;
} {
  if (typeof loginId !== "string" || typeof password !== "string") {
    throw new ValidationError("Login ID and password are required.");
  }

  const normalizedId = normalizeLoginId(loginId);

  if (normalizedId.length < MIN_LOGIN_ID_LEN || normalizedId.length > MAX_LOGIN_ID_LEN) {
    throw new ValidationError(
      `Login ID must be between ${MIN_LOGIN_ID_LEN} and ${MAX_LOGIN_ID_LEN} characters.`
    );
  }

  if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
    throw new ValidationError(
      `Password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`
    );
  }

  return { loginId: normalizedId, password };
}

function parseAdminRecord(raw: string | null): AdminRecord | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AdminRecord>;
    if (
      typeof parsed.loginId === "string" &&
      parsed.loginId.trim().length > 0 &&
      typeof parsed.passwordSalt === "string" &&
      typeof parsed.passwordHash === "string" &&
      typeof parsed.sessionSecret === "string"
    ) {
      return {
        loginId: parsed.loginId,
        passwordSalt: parsed.passwordSalt,
        passwordHash: parsed.passwordHash,
        sessionSecret: parsed.sessionSecret,
        createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function readAdminRecord(): Promise<AdminRecord | null> {
  if (isGitHubModeEnabled()) {
    const raw = await readSecretGistFile(AUTH_GIST_FILENAME);
    return parseAdminRecord(raw);
  }

  try {
    const raw = await fs.readFile(AUTH_FILE_PATH, "utf-8");
    return parseAdminRecord(raw);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

export async function isAdminConfigured(): Promise<boolean> {
  const record = await readAdminRecord();
  return record !== null;
}

/**
 * Permanently creates the single admin account.
 * - GitHub mode: stores record in the private Secret Gist (never in the public repo).
 * - Local mode: uses exclusive atomic file creation ("wx") in data/admin-auth.json.
 */
export async function createAdminAccountOnce(
  loginIdInput: string,
  passwordInput: string
): Promise<{ loginId: string; createdAt: string }> {
  const { loginId, password } = validateCredentialsInput(loginIdInput, passwordInput);

  const passwordSalt = crypto.randomBytes(16).toString("hex");
  const passwordHash = (await hashPassword(password, passwordSalt)).toString("hex");
  const sessionSecret = crypto.randomBytes(32).toString("hex");
  const createdAt = new Date().toISOString();

  const record: AdminRecord = {
    loginId,
    passwordSalt,
    passwordHash,
    sessionSecret,
    createdAt,
  };

  if (isGitHubModeEnabled()) {
    const existing = await readAdminRecord();
    if (existing) {
      throw new AdminAlreadyExistsError();
    }

    await writeSecretGistFile(AUTH_GIST_FILENAME, JSON.stringify(record, null, 2));

    // Re-read to reduce concurrent setup race risk
    const verified = await readAdminRecord();
    if (!verified || verified.loginId !== loginId || verified.createdAt !== createdAt) {
      throw new AdminAlreadyExistsError();
    }

    return { loginId, createdAt };
  }

  await fs.mkdir(DATA_DIR, { recursive: true });

  let handle: fs.FileHandle | null = null;
  try {
    // "wx" fails atomically if the file already exists
    handle = await fs.open(AUTH_FILE_PATH, "wx", 0o600);
    await handle.writeFile(JSON.stringify(record, null, 2), "utf-8");
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "EEXIST") {
      throw new AdminAlreadyExistsError();
    }
    throw err;
  } finally {
    if (handle) {
      await handle.close();
    }
  }

  return { loginId, createdAt };
}

export async function verifyAdminCredentials(
  loginIdInput: string,
  passwordInput: string
): Promise<{ ok: boolean; loginId?: string; notConfigured?: boolean }> {
  const record = await readAdminRecord();
  if (!record) {
    return { ok: false, notConfigured: true };
  }

  if (typeof loginIdInput !== "string" || typeof passwordInput !== "string") {
    return { ok: false };
  }

  const candidateId = normalizeLoginId(loginIdInput).toLowerCase();
  const storedId = record.loginId.trim().toLowerCase();

  const idA = Buffer.from(candidateId, "utf-8");
  const idB = Buffer.from(storedId, "utf-8");
  const maxIdLen = Math.max(idA.length, idB.length);
  const idAPadded = Buffer.alloc(maxIdLen);
  const idBPadded = Buffer.alloc(maxIdLen);
  idA.copy(idAPadded);
  idB.copy(idBPadded);
  const idMatches =
    idA.length === idB.length && crypto.timingSafeEqual(idAPadded, idBPadded);

  const computedHash = await hashPassword(passwordInput, record.passwordSalt);
  const storedHash = Buffer.from(record.passwordHash, "hex");
  const hashMatches =
    computedHash.length === storedHash.length &&
    crypto.timingSafeEqual(computedHash, storedHash);

  if (!idMatches || !hashMatches) {
    return { ok: false };
  }

  return { ok: true, loginId: record.loginId };
}

function getSigningSecret(record: AdminRecord): string {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : record.sessionSecret;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export async function createSessionToken(loginId: string): Promise<string> {
  const record = await readAdminRecord();
  if (!record) {
    throw new Error("Admin account is not configured.");
  }

  const now = Date.now();
  const payload: AdminSessionPayload = {
    loginId,
    iat: now,
    exp: now + SESSION_DURATION_MS,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const signature = signPayload(payloadB64, getSigningSecret(record));
  return `${payloadB64}.${signature}`;
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<AdminSessionPayload | null> {
  if (!token || typeof token !== "string") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) {
    return null;
  }

  const record = await readAdminRecord();
  if (!record) {
    return null;
  }

  const expectedSig = signPayload(payloadB64, getSigningSecret(record));
  const sigA = Buffer.from(providedSig, "utf-8");
  const sigB = Buffer.from(expectedSig, "utf-8");
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf-8")
    ) as AdminSessionPayload;

    if (
      typeof payload.loginId !== "string" ||
      typeof payload.exp !== "number" ||
      Date.now() > payload.exp ||
      payload.loginId !== record.loginId
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export async function getAdminSessionFromRequest(
  req: NextRequest
): Promise<AdminSessionPayload | null> {
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function shouldUseSecureCookie(req: NextRequest): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim() === "https";
  }
  return req.nextUrl.protocol === "https:";
}

export function getSessionCookieOptions(req: NextRequest) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  };
}

export function getClearedCookieOptions(req: NextRequest) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: shouldUseSecureCookie(req),
    path: "/",
    maxAge: 0,
  };
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip")?.trim() || "local";
}

export function checkLoginRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const now = Date.now();
  const entry = failedAttemptsByIp.get(ip);

  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }

  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }

  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = failedAttemptsByIp.get(ip);

  if (!entry || now > entry.resetAt) {
    failedAttemptsByIp.set(ip, { count: 1, resetAt: now + LOCKOUT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  failedAttemptsByIp.delete(ip);
}
