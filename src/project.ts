import type { PreviewFile, ScanResult } from "./types";

export const LIMITS = Object.freeze({
  maxFileBytes: 10 * 1024 * 1024,
  maxBundleBytes: 50 * 1024 * 1024,
  maxFiles: 100,
  maxPathCharacters: 512,
  maxPathDepth: 20,
});

const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".idea",
  ".vscode",
  ".cache",
  ".next",
  ".nuxt",
  ".output",
  ".vercel",
  ".netlify",
  ".wrangler",
  "node_modules",
  "coverage",
]);

const EXCLUDED_FILENAMES = new Set([
  ".gitignore",
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
  "manifest.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "id_rsa",
  "id_ed25519",
]);

const EXCLUDED_SUFFIXES = [
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".jks",
  ".keystore",
  ".sqlite",
  ".sqlite3",
  ".db",
  ".log",
  ".map",
];

export type FileSystemFactory = (url: string) => Acode.FileSystem;

export async function scanProject(
  rootUrl: string,
  filesystem: FileSystemFactory,
): Promise<ScanResult> {
  const files: PreviewFile[] = [];
  const excluded: string[] = [];
  let totalBytes = 0;

  async function walk(url: string, segments: string[]): Promise<void> {
    const entries = await filesystem(url).lsDir();
    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      const relativeSegments = [...segments, entry.name];
      const relativePath = relativeSegments.join("/");
      const exclusion = exclusionReason(entry.name, entry.isDirectory);
      if (exclusion) {
        excluded.push(`${relativePath} (${exclusion})`);
        continue;
      }
      validatePath(relativePath);

      if (entry.isDirectory) {
        await walk(entry.url, relativeSegments);
        continue;
      }
      if (!entry.isFile) {
        excluded.push(`${relativePath} (unsupported entry)`);
        continue;
      }
      if (files.length >= LIMITS.maxFiles) {
        throw new Error(`The project contains more than ${LIMITS.maxFiles} publishable files.`);
      }

      const file = filesystem(entry.url);
      const stat = await file.stat();
      if (!stat.canRead) throw new Error(`Acode cannot read ${relativePath}.`);
      if (stat.size > LIMITS.maxFileBytes) {
        throw new Error(`${relativePath} is larger than the 10 MB per-file limit.`);
      }
      totalBytes += stat.size;
      if (totalBytes > LIMITS.maxBundleBytes) {
        throw new Error("The project is larger than the 50 MB preview limit.");
      }

      const data = await file.readFile();
      const actualSize = data.byteLength;
      if (actualSize > LIMITS.maxFileBytes) {
        throw new Error(`${relativePath} is larger than the 10 MB per-file limit.`);
      }
      totalBytes += actualSize - stat.size;
      if (totalBytes > LIMITS.maxBundleBytes) {
        throw new Error("The project is larger than the 50 MB preview limit.");
      }
      files.push({
        path: relativePath,
        data,
        size: actualSize,
        contentType: inferContentType(relativePath),
        hash: await sha256Hex(data),
      });
    }
  }

  await walk(rootUrl, []);
  if (!files.some((file) => file.path === "index.html")) {
    throw new Error("The selected folder must contain index.html at its root.");
  }
  return { files, totalBytes, excluded };
}

export function exclusionReason(name: string, directory: boolean): string | null {
  const lower = name.toLowerCase();
  if (directory && (EXCLUDED_DIRECTORIES.has(lower) || lower.startsWith("."))) {
    return "excluded directory";
  }
  if (!directory && (lower === ".env" || lower.startsWith(".env."))) {
    return "environment file";
  }
  if (!directory && (lower.startsWith(".") || EXCLUDED_FILENAMES.has(lower))) {
    return "excluded file";
  }
  if (!directory && EXCLUDED_SUFFIXES.some((suffix) => lower.endsWith(suffix))) {
    return "potentially sensitive or development-only file";
  }
  if (!directory && /(?:credential|credentials|service-account|secret)s?\./i.test(lower)) {
    return "potential credential file";
  }
  return null;
}

export function validatePath(path: string): void {
  const segments = path.split("/");
  if (
    !path ||
    path.length > LIMITS.maxPathCharacters ||
    path.startsWith("/") ||
    path.endsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(path) ||
    segments.length > LIMITS.maxPathDepth ||
    segments.some((segment) => !segment || segment === "." || segment === ".." || segment.length > 255) ||
    path.toLowerCase().startsWith("__v/") ||
    path.toLowerCase().startsWith("__tempmd/")
  ) {
    throw new Error(`Unsafe preview path: ${path}`);
  }
}

export function inferContentType(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    cjs: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    txt: "text/plain; charset=utf-8",
    md: "text/markdown; charset=utf-8",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    wasm: "application/wasm",
    pdf: "application/pdf",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    webm: "video/webm",
  };
  return types[extension] ?? "application/octet-stream";
}

async function sha256Hex(value: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", value);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
