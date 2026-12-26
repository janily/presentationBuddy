// RUN_PREVIEW_BENCHMARK=1 pnpm exec vitest run route.benchmark.test.ts --reporter=verbose
// To compare revisions, copy this test unchanged to the other checkout.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { GET } from "./route";

it.runIf(process.env.RUN_PREVIEW_BENCHMARK === "1")("measures preview delivery before HTTP compression or network", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "preview-bench-"));
  vi.stubEnv("GENERATED_SLIDES_DIR", dir);
  const filename = "deck.html";
  const request = new Request("http://localhost/api/preview/deck.html");
  const prefix = '<!doctype html><html><body>样例<img src="data:image/webp;base64,';
  const suffix = '"></body></html>';
  const size = 10 * 1024 * 1024;
  const html = prefix + "A".repeat(size - Buffer.byteLength(prefix + suffix)) + suffix;
  const samples: { firstMs: number; totalMs: number; firstBytes: number }[] = [];
  try {
    await writeFile(path.join(dir, filename), html);
    for (let i = 0; i < 24; i++) {
      const start = performance.now();
      const response = await GET(request, { params: Promise.resolve({ filename }) });
      const reader = response.body!.getReader();
      const first = await reader.read();
      const firstMs = performance.now() - start;
      const firstBytes = first.value!.byteLength;
      let bytes = firstBytes;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
      }
      const totalMs = performance.now() - start;
      expect(bytes).toBe(size);
      if (i >= 3) samples.push({ firstMs, totalMs, firstBytes });
    }
    const medians = (key: keyof typeof samples[number]) =>
      samples.map(x => x[key]).sort((a, b) => a - b)[10];
    console.log({
      firstMs: medians("firstMs"),
      totalMs: medians("totalMs"),
      firstBytes: medians("firstBytes"),
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
