import { describe, expect, it } from "vitest";
import { exclusionReason, inferContentType, scanProject, validatePath } from "../src/project";

describe("project safety", () => {
  it("excludes secrets and development-only entries", () => {
    expect(exclusionReason(".env.production", false)).toBe("environment file");
    expect(exclusionReason("private.key", false)).toContain("sensitive");
    expect(exclusionReason("node_modules", true)).toBe("excluded directory");
    expect(exclusionReason("app.js", false)).toBeNull();
  });

  it("rejects unsafe paths", () => {
    expect(() => validatePath("../secret.txt")).toThrow("Unsafe preview path");
    expect(() => validatePath("assets\\logo.png")).toThrow("Unsafe preview path");
    expect(() => validatePath("assets/logo.png")).not.toThrow();
  });

  it("infers common static asset content types", () => {
    expect(inferContentType("index.html")).toContain("text/html");
    expect(inferContentType("assets/app.wasm")).toBe("application/wasm");
  });

  it("scans recursively while excluding unsafe files", async () => {
    const tree: Record<string, { entries?: Acode.File[]; data?: string }> = {
      root: {
        entries: [
          entry("index.html", "root/index.html", true),
          entry("assets", "root/assets", false),
          entry(".env", "root/.env", true),
        ],
      },
      "root/index.html": { data: "<h1>Hello</h1>" },
      "root/assets": { entries: [entry("app.js", "root/assets/app.js", true)] },
      "root/assets/app.js": { data: "console.log('ok')" },
    };
    const fs = (url: string): Acode.FileSystem => {
      const node = tree[url];
      return {
        lsDir: async () => node.entries ?? [],
        readFile: async () => new TextEncoder().encode(node.data ?? "").buffer,
        stat: async () => ({
          ...entry(url.split("/").pop()!, url, true),
          size: new TextEncoder().encode(node.data ?? "").byteLength,
          modifiedDate: 0,
          canRead: true,
          canWrite: false,
        }),
      } as Acode.FileSystem;
    };

    const result = await scanProject("root", fs);
    expect(result.files.map((file) => file.path)).toEqual(["assets/app.js", "index.html"]);
    expect(result.excluded).toEqual([".env (environment file)"]);
  });
});

function entry(name: string, url: string, file: boolean): Acode.File {
  return { name, url, isFile: file, isDirectory: !file, isLink: false };
}
