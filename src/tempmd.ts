import type { PreviewFile, PreviewRecord } from "./types";

const API_BASE_URL = "https://api.temp.md";

interface PublishSessionUpload {
  path: string;
  status: "expected" | "uploaded";
  url: string;
  headers?: Record<string, string>;
}

interface PublishSession {
  sessionId: string;
  tempId: string;
  versionId: string;
  uploadToken: string;
  uploads: PublishSessionUpload[];
  skipped: string[];
}

interface FinalizedPublish {
  tempId: string;
  versionId: string;
  canonicalUrl: string;
  expiresAt: string | null;
  updateToken?: string;
  claimLink?: string;
}

export class TempmdApiError extends Error {
  readonly name = "TempmdApiError";

  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export async function publishProject(input: {
  files: PreviewFile[];
  title: string;
  current?: PreviewRecord;
  fetcher?: typeof fetch;
  idempotencyKey?: string;
  onProgress?: (completed: number, total: number) => void;
}): Promise<PreviewRecord> {
  const fetcher = input.fetcher ?? fetch;
  const clientIdentity = `acode-plugin-tempmd/${__PLUGIN_VERSION__}`;
  const headers = new Headers({
    "Content-Type": "application/json",
    "Idempotency-Key": input.idempotencyKey ?? randomId(),
    "X-Tempmd-Client": clientIdentity,
  });
  if (input.current) headers.set("Authorization", `Bearer ${input.current.updateToken}`);

  const session = await requestJson<PublishSession>(fetcher, `${API_BASE_URL}/publish-sessions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      files: input.files.map(({ path, size, contentType, hash }) => ({
        path,
        size,
        contentType,
        hash,
      })),
      ...(input.current ? { tempId: input.current.tempId } : {}),
      title: normalizeTitle(input.title),
      spaMode: false,
    }),
  });

  const byPath = new Map(input.files.map((file) => [file.path, file]));
  const expected = session.uploads.filter((upload) => upload.status === "expected");
  let completed = 0;
  input.onProgress?.(completed, expected.length);
  for (const upload of expected) {
    const file = byPath.get(upload.path);
    if (!file) throw new Error(`The local project no longer contains ${upload.path}.`);
    const uploadHeaders = new Headers(upload.headers);
    uploadHeaders.set("Authorization", `Bearer ${session.uploadToken}`);
    uploadHeaders.set("Content-Type", file.contentType);
    uploadHeaders.set("X-Tempmd-Client", clientIdentity);
    const response = await fetcher(upload.url, {
      method: "PUT",
      headers: uploadHeaders,
      body: file.data,
    });
    if (!response.ok) throw await apiError(response, `Upload failed for ${upload.path}.`);
    completed += 1;
    input.onProgress?.(completed, expected.length);
  }

  const finalized = await requestJson<FinalizedPublish>(
    fetcher,
    `${API_BASE_URL}/publish-sessions/${encodeURIComponent(session.sessionId)}/finalize`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.uploadToken}`,
        "X-Tempmd-Client": clientIdentity,
      },
    },
  );
  const updateToken = finalized.updateToken ?? input.current?.updateToken;
  if (!updateToken) throw new Error("temp.md did not return an update capability.");

  return {
    schemaVersion: 1,
    tempId: finalized.tempId,
    canonicalUrl: finalized.canonicalUrl,
    updateToken,
    expiresAt: finalized.expiresAt,
    updatedAt: new Date().toISOString(),
    ...(finalized.claimLink ? { claimLink: finalized.claimLink } : {}),
  };
}

export async function revokePreview(
  record: PreviewRecord,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  await requestJson(fetcher, `${API_BASE_URL}/temps/${encodeURIComponent(record.tempId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${record.updateToken}`,
      "X-Tempmd-Client": `acode-plugin-tempmd/${__PLUGIN_VERSION__}`,
    },
  });
}

async function requestJson<T = unknown>(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<T> {
  const response = await fetcher(url, init);
  if (!response.ok) throw await apiError(response, "temp.md request failed.");
  return (await response.json()) as T;
}

async function apiError(response: Response, fallback: string): Promise<TempmdApiError> {
  let body: Record<string, unknown> | undefined;
  try {
    const parsed = (await response.json()) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = undefined;
  }
  const message = typeof body?.message === "string" ? body.message : fallback;
  const code = typeof body?.code === "string" ? body.code : "request_failed";
  const requestId = response.headers.get("X-Request-Id") ??
    (typeof body?.request_id === "string" ? body.request_id : undefined);
  return new TempmdApiError(message, response.status, code, requestId);
}

function normalizeTitle(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Acode preview";
}

function randomId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
