const GITHUB_API_BASE = "https://api.github.com";
const DEFAULT_OWNER = "Parth15-in";
const DEFAULT_REPO = "Portfolio";
const DEFAULT_BRANCH = "main";
const DEFAULT_RESUME_PATH = "public/Parth_Patel_Resume.pdf";
export const AUTH_GIST_FILENAME = "admin-auth.json";
export const RESUME_META_GIST_FILENAME = "resume-meta.json";

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  resumePath: string;
  authGistId: string;
}

export class GitHubStorageError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "GitHubStorageError";
    this.status = status;
  }
}

export function isGitHubModeEnabled(): boolean {
  const token = process.env.GITHUB_TOKEN?.trim();
  const gistId = process.env.GITHUB_AUTH_GIST_ID?.trim();
  return Boolean(token && gistId);
}

export function isGitHubResumeEnabled(): boolean {
  return Boolean(process.env.GITHUB_TOKEN?.trim());
}

export function getGitHubConfig(): GitHubConfig {
  const token = process.env.GITHUB_TOKEN?.trim() || "";
  const owner = process.env.GITHUB_OWNER?.trim() || DEFAULT_OWNER;
  const repo = process.env.GITHUB_REPO?.trim() || DEFAULT_REPO;
  const branch = process.env.GITHUB_BRANCH?.trim() || DEFAULT_BRANCH;
  const resumePath = process.env.GITHUB_RESUME_PATH?.trim() || DEFAULT_RESUME_PATH;
  const authGistId = process.env.GITHUB_AUTH_GIST_ID?.trim() || "";

  if (!token) {
    throw new GitHubStorageError("GITHUB_TOKEN is not configured.");
  }

  return { token, owner, repo, branch, resumePath, authGistId };
}

function buildHeaders(token: string, accept = "application/vnd.github+json"): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "parth-portfolio-admin",
  };
}

interface GistFile {
  filename?: string;
  content?: string;
  raw_url?: string;
  truncated?: boolean;
}

interface GistResponse {
  id: string;
  public: boolean;
  files?: Record<string, GistFile | undefined>;
}

async function fetchGist(config: GitHubConfig): Promise<GistResponse> {
  if (!config.authGistId) {
    throw new GitHubStorageError("GITHUB_AUTH_GIST_ID is not configured.");
  }

  const res = await fetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(config.authGistId)}`, {
    method: "GET",
    headers: buildHeaders(config.token),
    cache: "no-store",
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new GitHubStorageError(
      `Failed to read Secret Gist (HTTP ${res.status}). Check GITHUB_TOKEN Gists permission and GITHUB_AUTH_GIST_ID.${detail ? ` ${detail.slice(0, 180)}` : ""}`,
      res.status
    );
  }

  const gist = (await res.json()) as GistResponse;

  // Hard security guard: never store or trust admin credentials in a public gist
  if (gist.public === true) {
    throw new GitHubStorageError(
      "Security check failed: GITHUB_AUTH_GIST_ID points to a PUBLIC gist. Delete it and create a SECRET gist instead.",
      400
    );
  }

  return gist;
}

export async function readSecretGistFile(filename: string): Promise<string | null> {
  const config = getGitHubConfig();
  const gist = await fetchGist(config);
  const file = gist.files?.[filename];

  if (!file) {
    return null;
  }

  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url, {
      headers: buildHeaders(config.token),
      cache: "no-store",
    });
    if (!rawRes.ok) {
      throw new GitHubStorageError(`Failed to read truncated gist file ${filename}.`, rawRes.status);
    }
    return rawRes.text();
  }

  return typeof file.content === "string" ? file.content : null;
}

export async function writeSecretGistFile(filename: string, content: string): Promise<void> {
  const config = getGitHubConfig();
  // Re-verify gist is secret before writing
  await fetchGist(config);

  const res = await fetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(config.authGistId)}`, {
    method: "PATCH",
    headers: {
      ...buildHeaders(config.token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      files: {
        [filename]: { content },
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new GitHubStorageError(
      `Failed to write Secret Gist (HTTP ${res.status}). Check GITHUB_TOKEN Gists read/write permission.${detail ? ` ${detail.slice(0, 180)}` : ""}`,
      res.status
    );
  }
}

interface RepoFileMeta {
  sha: string;
  size: number;
}

async function getRepoFileSha(config: GitHubConfig): Promise<RepoFileMeta | null> {
  const encodedPath = config.resumePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(config.token),
    cache: "no-store",
  });

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new GitHubStorageError(
      `Failed to read ${config.resumePath} from GitHub (HTTP ${res.status}).${detail ? ` ${detail.slice(0, 180)}` : ""}`,
      res.status
    );
  }

  const data = (await res.json()) as { sha?: string; size?: number };
  if (typeof data.sha !== "string") {
    return null;
  }
  return { sha: data.sha, size: typeof data.size === "number" ? data.size : 0 };
}

export async function fetchResumePdfFromGitHub(): Promise<Buffer> {
  const config = getGitHubConfig();
  const encodedPath = config.resumePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(config.token, "application/vnd.github.raw+json"),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new GitHubStorageError(
      `Failed to fetch resume PDF from GitHub (HTTP ${res.status}).`,
      res.status
    );
  }

  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export interface GitHubCommitResult {
  commitSha: string;
  commitUrl: string;
  fileSha: string;
}

export async function commitResumePdfToGitHub(
  buffer: Buffer,
  originalFileName: string
): Promise<GitHubCommitResult> {
  const config = getGitHubConfig();
  const existing = await getRepoFileSha(config);

  const encodedPath = config.resumePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
  const payload: Record<string, string> = {
    message: `chore(resume): update ${pathBasenameSafe(config.resumePath)} (${originalFileName})`,
    content: buffer.toString("base64"),
    branch: config.branch,
  };

  if (existing?.sha) {
    payload.sha = existing.sha;
  }

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      ...buildHeaders(config.token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new GitHubStorageError(
      `Failed to commit resume PDF to GitHub (HTTP ${res.status}). Check GITHUB_TOKEN Contents read/write permission.${detail ? ` ${detail.slice(0, 180)}` : ""}`,
      res.status
    );
  }

  const data = (await res.json()) as {
    content?: { sha?: string };
    commit?: { sha?: string; html_url?: string };
  };

  return {
    commitSha: data.commit?.sha || "",
    commitUrl:
      data.commit?.html_url ||
      `https://github.com/${config.owner}/${config.repo}/commits/${config.branch}`,
    fileSha: data.content?.sha || "",
  };
}

function pathBasenameSafe(filePath: string): string {
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}
