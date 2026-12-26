import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../../../../next.config";
import { saveHtmlToFile } from "@/src/utils/save-html-to-file";
import { GET } from "./route";

const preview = (filename: string) => GET(new Request("http://localhost/api/preview/"), {
  params: Promise.resolve({ filename }),
});

describe("HTML preview", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "buddy-preview-"));
    vi.stubEnv("GENERATED_SLIDES_DIR", dir);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("streams exact UTF-8 bytes and isolates model HTML even on direct navigation", async () => {
    const html = "<!doctype html><html>" + "中文".repeat(50000) + "<script>start()</script></html>";
    const url = await saveHtmlToFile(html);
    const response = await preview(path.basename(url));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const policy = response.headers.get("content-security-policy");
    expect(policy).toContain("sandbox allow-scripts");
    expect(policy).not.toContain("allow-same-origin");
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'unsafe-inline'");
    expect(await response.text()).toBe(html);
  });

  it("bounds the first read and supports cancelling a large preview early", async () => {
    const url = await saveHtmlToFile("A".repeat(2 * 1024 * 1024));
    const response = await preview(path.basename(url));
    const reader = response.body!.getReader();
    expect((await reader.read()).value!.byteLength).toBeLessThanOrEqual(256 * 1024);
    await reader.cancel();
    expect((await reader.read()).done).toBe(true);
  });

  it("applies the same sandbox to existing /generated-slides links", async () => {
    const rules = await nextConfig.headers?.();
    const legacy = rules?.find(rule => rule.source === "/generated-slides/:path*");
    const csp = legacy?.headers.find(header => header.key === "Content-Security-Policy")?.value;
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
  });

  it.each(["../a.html", "a/b.html", "a\\b.html", "a.js", "a\0.html", ".secret.html"])("rejects invalid name %s", async name => {
    expect((await preview(name)).status).toBe(400);
  });

  it("does not follow links or serve directories", async () => {
    await mkdir(path.join(dir, "directory.html"));
    await writeFile(path.join(dir, "private.txt"), "private");
    await symlink("private.txt", path.join(dir, "link.html"));
    for (const name of ["missing.html", "directory.html", "link.html"]) {
      expect((await preview(name)).status).toBe(404);
    }
  });
});
