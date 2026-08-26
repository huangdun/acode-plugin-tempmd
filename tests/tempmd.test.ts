import { beforeEach, describe, expect, it, vi } from "vitest";
import { publishProject, revokePreview, TempmdApiError } from "../src/tempmd";
import type { PreviewFile, PreviewRecord } from "../src/types";

vi.stubGlobal("__PLUGIN_VERSION__", "0.1.0-test");

const file: PreviewFile = {
  path: "index.html",
  data: new TextEncoder().encode("<h1>Hello</h1>").buffer,
  size: 14,
  contentType: "text/html; charset=utf-8",
  hash: "hash-1",
};

const current: PreviewRecord = {
  schemaVersion: 1,
  tempId: "temp-existing",
  canonicalUrl: "https://temp-existing.temp.md",
  updateToken: "update-secret",
  expiresAt: "2026-09-02T00:00:00.000Z",
  updatedAt: "2026-08-26T00:00:00.000Z",
};

describe("temp.md API", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("publishes a multi-file session without an account token", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        sessionId: "session-1",
        tempId: "temp-1",
        versionId: "version-1",
        uploadToken: "upload-secret",
        uploads: [{ path: "index.html", status: "expected", url: "https://api.temp.md/upload" }],
        skipped: [],
      }, 201))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse({
        tempId: "temp-1",
        versionId: "version-1",
        canonicalUrl: "https://temp-1.temp.md",
        expiresAt: "2026-09-02T00:00:00.000Z",
        updateToken: "new-update-secret",
        claimLink: "https://temp.md/claim?id=temp-1&token=claim-secret",
      }));

    const result = await publishProject({
      files: [file],
      title: "Hello",
      fetcher,
      idempotencyKey: "idem-1",
    });

    expect(result.canonicalUrl).toBe("https://temp-1.temp.md");
    const create = new Request(fetcher.mock.calls[0][0] as string, fetcher.mock.calls[0][1]);
    expect(create.headers.get("Authorization")).toBeNull();
    expect(await create.json()).toMatchObject({ files: [{ path: "index.html" }], title: "Hello" });
    const upload = new Request(fetcher.mock.calls[1][0] as string, fetcher.mock.calls[1][1]);
    expect(upload.headers.get("Authorization")).toBe("Bearer upload-secret");
  });

  it("updates the same URL with its scoped capability", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        sessionId: "session-2",
        tempId: current.tempId,
        versionId: "version-2",
        uploadToken: "upload-secret-2",
        uploads: [],
        skipped: ["index.html"],
      }, 201))
      .mockResolvedValueOnce(jsonResponse({
        tempId: current.tempId,
        versionId: "version-2",
        canonicalUrl: current.canonicalUrl,
        expiresAt: "2026-09-03T00:00:00.000Z",
      }));

    const result = await publishProject({ files: [file], title: "Hello", current, fetcher });
    expect(result.updateToken).toBe(current.updateToken);
    const create = new Request(fetcher.mock.calls[0][0] as string, fetcher.mock.calls[0][1]);
    expect(create.headers.get("Authorization")).toBe("Bearer update-secret");
  });

  it("revokes using only the preview capability", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ ok: true }));
    await revokePreview(current, fetcher);
    const request = new Request(fetcher.mock.calls[0][0] as string, fetcher.mock.calls[0][1]);
    expect(request.method).toBe("DELETE");
    expect(request.headers.get("Authorization")).toBe("Bearer update-secret");
  });

  it("returns structured API errors without exposing response secrets", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({
      code: "rate_limited",
      message: "Try again later.",
      updateToken: "do-not-expose",
    }, 429, { "X-Request-Id": "request-1" }));

    await expect(publishProject({ files: [file], title: "Hello", fetcher })).rejects.toEqual(
      expect.objectContaining<Partial<TempmdApiError>>({
        message: "Try again later.",
        code: "rate_limited",
        requestId: "request-1",
      }),
    );
  });
});

function jsonResponse(value: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
