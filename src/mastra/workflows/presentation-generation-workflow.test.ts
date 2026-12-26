import { afterEach, describe, expect, it, vi } from "vitest";
import { saveHtmlToFile } from "@/src/utils/save-html-to-file";
import { presentationHtmlGenerationStep, presentationOutlineSuggestionStep, runWithFrontendSlidesRepair, withPresentationTimeout } from "./presentation-generation-workflow";

vi.mock("@/src/utils/save-html-to-file", () => ({ saveHtmlToFile: vi.fn(async () => "/api/preview/demo.html") }));

describe("presentation stream deadlines", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("clears timers after successful stream reads instead of accumulating one per chunk", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < 100; i++) {
      await expect(withPresentationTimeout(Promise.resolve(i), 240_000, "idle")).resolves.toBe(i);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timeout when the underlying read fails", async () => {
    vi.useFakeTimers();
    await expect(withPresentationTimeout(Promise.reject(new Error("provider failed")), 240_000, "idle")).rejects.toThrow("provider failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects a stalled read at the configured deadline", async () => {
    vi.useFakeTimers();
    const pending = withPresentationTimeout(new Promise(() => undefined), 100, "stream idle");
    const assertion = expect(pending).rejects.toThrow("stream idle");
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("frontend-slides generation retry", () => {
  it("does not run repair after the request is cancelled", async () => {
    const controller = new AbortController();
    const repairAttempt = vi.fn();
    const initialAttempt = vi.fn(async () => {
      controller.abort();
      throw new Error("promise 'text' was not resolved or rejected when stream finished");
    });

    await expect(runWithFrontendSlidesRepair({
      abortSignal: controller.signal,
      initialAttempt,
      repairAttempt,
    })).rejects.toThrow("Presentation HTML generation was cancelled by the client");

    expect(initialAttempt).toHaveBeenCalledOnce();
    expect(repairAttempt).not.toHaveBeenCalled();
  });

  it("stops waiting for an in-flight initial attempt as soon as the request is cancelled", async () => {
    const controller = new AbortController();
    const repairAttempt = vi.fn();
    const result = runWithFrontendSlidesRepair({
      abortSignal: controller.signal,
      initialAttempt: () => new Promise<string>(() => undefined),
      repairAttempt,
    });

    controller.abort();

    await expect(result).rejects.toThrow("Presentation HTML generation was cancelled by the client");
    expect(repairAttempt).not.toHaveBeenCalled();
  });
});

describe("presentation outline stream", () => {
  const slides = Array.from({ length: 3 }, (_, i) => ({
    pageNumber: i + 1, title: `Slide ${i + 1}`, purpose: "demo", keyPoints: ["one"], designSuggestion: "hero",
  }));
  const outline = { title: "Demo", narrativeGoal: "Goal", sections: [], slides, designGuidance: [] };

  function execute(stream: () => Promise<unknown>, signal?: AbortSignal) {
    const write = vi.fn();
    const generate = vi.fn(async () => ({ object: outline }));
    const result = presentationOutlineSuggestionStep.execute({
      inputData: {
        topic: "private topic", pageCount: 3, autoApproveOutline: true,
        artifact: { operationId: "internal-id", deckId: "internal-deck", baseVersion: 0, targetVersion: 1 },
      },
      writer: { write },
      mastra: { getAgent: () => ({ stream, generate }) },
      abortSignal: signal,
    } as never);
    return { result, write, generate };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reuses the edited outline and reflects removed slides without another model call", async () => {
    await expect(presentationOutlineSuggestionStep.execute({
      inputData: { topic: "Test", pageCount: 8 },
      resumeData: { approvedOutline: outline },
    } as never)).resolves.toMatchObject({ pageCount: 3, outline });
  });

  it("resumes short legacy outlines without forwarding an invalid pageCount", async () => {
    const short = { ...outline, slides: slides.slice(0, 1) };
    await expect(presentationOutlineSuggestionStep.execute({
      inputData: { topic: "Test", pageCount: 8 },
      resumeData: { approvedOutline: short },
    } as never)).resolves.toMatchObject({ pageCount: undefined, outline: short });
  });

  it("coalesces bursts, keeps new slides and slow edits visible, and always sends the final validated outline", async () => {
    vi.useFakeTimers();
    async function* chunks() {
      for (let n = 0; n < 100; n++) yield { title: String(n) };
      yield { slides: slides.slice(0, 1) };
      await new Promise(resolve => setTimeout(resolve, 13000));
      yield { slides: [{ ...slides[0], title: "edited" }] };
    }
    const stream = vi.fn(async () => ({ objectStream: chunks(), object: Promise.resolve(outline) }));
    const { result, write, generate } = execute(stream);
    await vi.advanceTimersByTimeAsync(13000);
    await expect(result).resolves.toMatchObject({ outline });
    expect(generate).not.toHaveBeenCalled();
    expect(JSON.stringify(stream.mock.calls)).not.toContain("internal-id");
    const events = write.mock.calls.map(([event]) => event);
    expect(events.map(e => e.data.status)).toEqual([
      "loading", "loading", "streaming", "streaming", "streaming", "completed",
    ]);
    expect(new Set(events.map(e => e.id))).toEqual(new Set(["outline-progress"]));
    expect(events.at(-2).data.outline.slides[0].title).toBe("edited");
    expect(events.at(-1).data.outline).toEqual(outline);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not retry or leave timers running when cancelled during a stalled provider call", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const { result, generate } = execute(() => new Promise(() => undefined), controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(generate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts a stalled first request before retrying with a bounded fallback", async () => {
    vi.useFakeTimers();
    const stream = vi.fn(async () => new Promise(() => undefined));
    const { result, generate } = execute(stream);
    await vi.advanceTimersByTimeAsync(90000);
    await expect(result).resolves.toMatchObject({ outline });
    expect(stream).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      abortSignal: expect.objectContaining({ aborted: true }),
    }));
    expect(generate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries an incorrect requested page count exactly once", async () => {
    const extra = { ...slides[0], pageNumber: 4 };
    const { result, generate } = execute(async () => ({
      objectStream: new ReadableStream({ start(controller) { controller.close(); } }), object: Promise.resolve({ ...outline, slides: [...slides, extra] }),
    }));
    await expect(result).resolves.toMatchObject({ outline });
    expect(generate).toHaveBeenCalledOnce();
  });

  it("keeps the brief out of logs and avoids forwarding provider errors", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result, generate } = execute(async () => { throw new Error("provider-private-key"); });
    await result;
    expect(JSON.stringify([log.mock.calls, warn.mock.calls])).not.toMatch(/private topic|provider-private-key/);
    expect(JSON.stringify(generate.mock.calls)).not.toContain("provider-private-key");
  });
});

describe("HTML generation boundary", () => {
  const html = `<!doctype html><html><head><style>
    .slide { visibility:hidden;pointer-events:none }
    .slide.active { visibility:visible;pointer-events:auto }
    @media (prefers-reduced-motion:reduce) { * { animation:none } }
    </style></head><body><div class="deck-viewport"><main class="deck-stage">
    <section class="slide active">Intro</section></main></div>
    <script>addEventListener('keydown', () => {})</script></body></html>`;
  const outline = {
    title: "Demo", narrativeGoal: "Demo", sections: [], designGuidance: [],
    slides: [{ pageNumber: 1, title: "Intro", purpose: "Demo", keyPoints: ["Intro"], designSuggestion: "Hero" }],
  };

  function response(text: string) {
    const fullStream = new ReadableStream({
      start(controller) {
        controller.enqueue({ type: "text-delta", payload: { text } });
        controller.close();
      },
    });
    return { fullStream };
  }

  function execute(stream: () => Promise<unknown>) {
    const write = vi.fn();
    const result = presentationHtmlGenerationStep.execute({
      inputData: { topic: "Demo", outline },
      writer: { write },
      mastra: { getAgent: () => ({ stream }) },
    } as never);
    return { write, result };
  }

  afterEach(() => vi.clearAllMocks());

  it("regenerates a truncated response once, then saves the validated version with one progress ID", async () => {
    const stream = vi.fn().mockResolvedValueOnce(response("<html>")).mockResolvedValueOnce(response(html));
    const { result, write } = execute(stream);
    await expect(result).resolves.toMatchObject({
      html: expect.stringContaining("data-presentation-buddy-viewport-fill"),
      htmlUrl: "/api/preview/demo.html",
    });
    expect(saveHtmlToFile).toHaveBeenCalledOnce();
    expect(stream).toHaveBeenCalledTimes(2);
    expect(stream.mock.calls[1][0][0].content).toContain("Failed to extract HTML");
    expect(new Set(write.mock.calls.map(([event]) => event.id))).toEqual(new Set(["html-progress"]));
    expect(write.mock.calls.at(-1)?.[0].data.status).toBe("completed");
  });

  it("never publishes invalid HTML or echoes provider errors into a repair prompt", async () => {
    const stream = vi.fn()
      .mockRejectedValueOnce(new Error("provider-private-key"))
      .mockResolvedValueOnce(response(html.replace("keydown", "click")));
    const { result, write } = execute(stream);
    await expect(result).rejects.toThrow(/keyboard navigation/);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(saveHtmlToFile).not.toHaveBeenCalled();
    expect(JSON.stringify([stream.mock.calls, write.mock.calls])).not.toContain("provider-private-key");
    expect(write.mock.calls.at(-1)?.[0].data.status).toBe("failed");
  });
});
