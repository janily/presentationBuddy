// RUN_GENERATION_BENCHMARK=1 pnpm exec vitest run presentation-generation-workflow.benchmark --reporter=verbose --silent=false
// Copy this file unchanged into a baseline checkout for a like-for-like comparison.
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { readUIMessageStream, type UIMessage } from "ai";
import { expect, it, vi } from "vitest";
import { assertFrontendSlidesDocument } from "@/src/services/frontend-slides/html-validator";
import { buildFrontendSlidesMastraPrompt } from "@/src/services/frontend-slides/prompt-builder";
import { loadFrontendSlidesFinalContext } from "@/src/services/frontend-slides/skill-loader";
import { getFrontendSlideStyle } from "@/src/services/frontend-slides/style-catalog";
import { ensureFrontendSlidesStyleContract } from "@/src/services/frontend-slides/style-contract";
import { mapOutlineToFrontendSlides } from "@/src/utils/outline-to-slides-mapper";
import { presentationOutlineSuggestionStep } from "./presentation-generation-workflow";

vi.mock("node:fs/promises", { spy: true });

const slides = Array.from({ length: 10 }, (_, i) => ({
  pageNumber: i + 1, title: `项目进展 ${i + 1}`, purpose: "介绍当前的进展和计划",
  keyPoints: ["任务分解", "审查建议"], designSuggestion: "使用时间轴展示任务依赖关系。".repeat(7),
}));
const outline = { title: "进展", narrativeGoal: "明确目标", sections: [], slides, designGuidance: [] };

async function measureOutlineEvents() {
  vi.useFakeTimers({ toFake: ["Date"], now: 1700000000000 });
  const events: { type: "data-presentationOutline"; data: { outline?: typeof outline } }[] = [];
  async function* partials() {
    for (const [i, slide] of slides.entries()) {
      for (let n = 1; n <= 80; n++) {
        vi.setSystemTime(Date.now() + 20);
        yield { ...outline, slides: [...slides.slice(0, i), { ...slide, designSuggestion: slide.designSuggestion.slice(0, n) }] };
      }
    }
  }
  const agent = { stream: async () => ({ objectStream: partials(), object: Promise.resolve(outline) }) };
  try {
    await presentationOutlineSuggestionStep.execute({
      inputData: { topic: "进展", pageCount: 10, autoApproveOutline: true },
      writer: { write: (event: typeof events[number]) => events.push(event) },
      mastra: { getAgent: () => agent },
    } as never);
    expect(events.at(-1)?.data.outline).toEqual(outline);
    const bytes = Buffer.byteLength(JSON.stringify(events));
    const stream = new ReadableStream({
      start(controller) {
        for (const event of events) controller.enqueue(event);
        controller.close();
      },
    });
    let parts: UIMessage["parts"] = [];
    for await (const message of readUIMessageStream({ stream, terminateOnError: true })) {
      parts = message.parts;
    }
    expect(parts.at(-1)).toMatchObject({ data: { status: "completed", outline } });
    return {
      events: events.length, bytes,
      retainedParts: parts.length, retainedBytes: Buffer.byteLength(JSON.stringify(parts)),
    };
  } finally {
    vi.useRealTimers();
  }
}

function medianMs(run: () => void) {
  const samples = Array.from({ length: 21 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[10].toFixed(3);
}

it.skipIf(process.env.RUN_GENERATION_BENCHMARK === "1")("bounds cumulative outline traffic and keeps only the final snapshot", async () => {
  const metrics = await measureOutlineEvents();
  expect(metrics.events).toBeLessThan(80);
  expect(metrics.bytes).toBeLessThan(230_000);
  expect(metrics.retainedParts).toBe(1);
});

it.runIf(process.env.RUN_GENERATION_BENCHMARK === "1")("reports offline generation metrics", { timeout: 30000 }, async () => {
  const outlineStream = await measureOutlineEvents();
  const style = getFrontendSlideStyle("bold-template-vellum")!;
  vi.stubEnv("NODE_ENV", "production");
  try {
    vi.mocked(readFile).mockClear();
    const context = await loadFrontendSlidesFinalContext(style);
    for (let n = 1; n < 100; n++) {
      await loadFrontendSlidesFinalContext(style);
    }
    const readsPer100Decks = vi.mocked(readFile).mock.calls.length;
    const input = mapOutlineToFrontendSlides(outline, style.name, { styleSpec: style });
    const a = buildFrontendSlidesMastraPrompt(input, context);
    const b = buildFrontendSlidesMastraPrompt({ ...input, title: "其他文稿" }, context);
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;

    // A stress case for equivalent-token validation. The color is rendered via a chain of 80 aliases.
    const aliases = Array.from({ length: 80 }, (_, n) => `--a${n + 1}:var(--a${n});`).join("");
    const html = ensureFrontendSlidesStyleContract(`<html><head><style>
      :root { --a0:${style.palette.accent}; ${aliases} }
      .slide { visibility:hidden;pointer-events:none;color:var(--a80);background:${style.palette.background};font-family:"${style.typography.body}"; }
      h1 { font-family:"${style.typography.display}"; }
      .slide.active { visibility:visible;pointer-events:auto; }
      @media (prefers-reduced-motion: reduce) { * { animation:none; } }
      </style></head><body><div class="deck-viewport"><main class="deck-stage">
      ${slides.map(s => `<section class="slide">${s.title}</section>`).join("")}
      </main></div><script>addEventListener("keydown",() => {})</script></body></html>`, style);
    console.log({
      outlineStream,
      readsPer100Decks,
      sharedPromptPrefixBytes: Buffer.byteLength(a.slice(0, i)),
      aliasValidationMedianMs: medianMs(() => assertFrontendSlidesDocument(html, slides.length, style)),
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
