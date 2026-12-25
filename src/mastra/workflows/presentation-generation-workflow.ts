import { embedMaterialImages } from "@/src/services/materials/store";
import { usesJsonPromptInjection } from "../../utils/model-provider";
import { createStep, createWorkflow } from "@mastra/core";
import z from "zod";
import {
  FrontendSlidesValidationError,
  assertFrontendSlidesDocument,
  extractHtmlFromAgentResult,
  stripHtmlCodeFence,
} from "@/src/services/frontend-slides/html-validator";
import { ensureFrontendSlidesViewportFill } from "@/src/services/frontend-slides/viewport-fill";
import { ensureFrontendSlidesStyleContract } from "@/src/services/frontend-slides/style-contract";
import { loadFrontendSlidesFinalContext } from "@/src/services/frontend-slides/skill-loader";
import {
  buildFrontendSlidesMastraPrompt,
  buildFrontendSlidesRepairPrompt,
} from "@/src/services/frontend-slides/prompt-builder";
import { saveHtmlToFile } from "@/src/utils/save-html-to-file";
import { savePresentationArtifact } from "@/src/services/presentation-artifacts/artifact-store";
import {
  assertProposalExecution,
  getAgentProposal,
  markProposalConsumed,
} from "@/src/services/agent-proposals/proposal-store";
import { MIN_PRESENTATION_SLIDE_COUNT } from "@/src/utils/structure-revision-page-count";
import { mapOutlineToFrontendSlides } from "@/src/utils/outline-to-slides-mapper";
import { presentationInputSchema, presentationOutlineSchema } from "./presentation-generation-schemas";
import { validateOutlineRevisionResult } from "./outline-revision-validation";

// Progress chunks are best-effort telemetry: if the underlying stream was already
// closed/canceled (e.g. the client aborted the request), writer.write() throws
// "Invalid state: WritableStream is locked"/closed errors that must not crash the step.
function safeWrite(writer: { write: (chunk: unknown) => unknown }, chunk: unknown) {
  try {
    const result = writer.write(chunk);
    if (result && typeof (result as Promise<unknown>).catch === "function") {
      (result as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    // ignore
  }
}

type PresentationOutlineStepData = {
  status: "loading" | "streaming" | "completed" | "failed";
  outline?: Partial<z.infer<typeof presentationOutlineSchema>>;
  message?: string;
  progress?: number;
  lastUpdatedAt?: number;
  steps?: OutlineProgressStep[];
};

type OutlineProgressStepId = "prepare" | "analyze" | "structure" | "detail" | "review";

type OutlineProgressStep = {
  id: OutlineProgressStepId;
  label: string;
  status: "pending" | "active" | "completed";
  detail?: string;
};

type PresentationHtmlStepData = {
  status: "in-progress" | "completed" | "failed";
  phase?: "structure" | "html" | "styles" | "bundle";
  message?: string;
  progress?: number;
  generator?: "frontend-slides";
  regenerationReason?: string;
  generatedCharacters?: number;
  lastUpdatedAt?: number;
  steps?: HtmlGenerationProgressStep[];
  html?: string;
  htmlUrl?: string;
  artifact?: {
    operationId: string;
    deckId: string;
    version: number;
  };
};

type HtmlGenerationProgressStepId = "prepare" | "load-skill" | "compose" | "regenerate" | "validate" | "save";

type HtmlGenerationProgressStep = {
  id: HtmlGenerationProgressStepId;
  label: string;
  status: "pending" | "active" | "completed";
  detail?: string;
};

// Free-tier reasoning models (e.g. tencent/hy3:free) can think for a long time
// before emitting the first structured token, so idle timeouts must be generous.
const isProduction = process.env.NODE_ENV === "production";
const TIMEOUT_MULTIPLIER = isProduction ? 1.5 : 1;
const OUTLINE_GENERATION_TIMEOUT_MS = Math.floor(300_000 * TIMEOUT_MULTIPLIER);
const OUTLINE_PREVIEW_INTERVAL_MS = 400;
const HTML_STREAM_IDLE_TIMEOUT_MS = Math.floor(240_000 * TIMEOUT_MULTIPLIER);
const OUTLINE_STREAM_IDLE_TIMEOUT_MS = Math.floor(180_000 * TIMEOUT_MULTIPLIER);
const OUTLINE_FIRST_UPDATE_TIMEOUT_MS = Math.floor(60_000 * TIMEOUT_MULTIPLIER);
const FRONTEND_SLIDES_TIMEOUT_MS = Math.floor(420_000 * TIMEOUT_MULTIPLIER);
const HTML_MAX_OUTPUT_TOKENS = Math.max(
  8_192,
  Number.parseInt(process.env.PRESENTATION_HTML_MAX_OUTPUT_TOKENS ?? "32768", 10) || 32_768,
);

let didLogTimeoutConfiguration = false;

function logTimeoutConfiguration() {
  if (didLogTimeoutConfiguration) return;
  didLogTimeoutConfiguration = true;

  console.log("Presentation workflow timeout configuration:", {
    environment: isProduction ? "production" : "development",
    multiplier: TIMEOUT_MULTIPLIER,
    outlineGenerationTimeoutMs: OUTLINE_GENERATION_TIMEOUT_MS,
    frontendSlidesTimeoutMs: FRONTEND_SLIDES_TIMEOUT_MS,
    htmlMaxOutputTokens: HTML_MAX_OUTPUT_TOKENS,
    outlineFirstUpdateTimeoutMs: OUTLINE_FIRST_UPDATE_TIMEOUT_MS,
    outlineStreamIdleTimeoutMs: OUTLINE_STREAM_IDLE_TIMEOUT_MS,
    htmlStreamIdleTimeoutMs: HTML_STREAM_IDLE_TIMEOUT_MS,
  });
}

export async function withPresentationTimeout<T>(
  operation: PromiseLike<T>,
  ms: number,
  message: string,
  signal?: AbortSignal,
) {
  let onAbort: (() => void) | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(message)), ms);
        if (signal) {
          onAbort = () => reject(signal.reason);
          if (signal.aborted) onAbort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
      }),
    ]);
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

// A stalled provider must stop consuming resources before a retry begins.
// Apply the same deadline to setup, each read and final aggregation.
function modelAttempt(parent: AbortSignal | undefined, totalMs: number) {
  const controller = new AbortController();
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  const deadline = Date.now() + totalMs;
  return {
    signal,
    abort: () => controller.abort(),
    async wait<T>(operation: PromiseLike<T>, idleMs = totalMs) {
      const remaining = deadline - Date.now();
      try {
        const result = await withPresentationTimeout(
          operation,
          Math.min(idleMs, remaining),
          remaining <= idleMs ? "Model generation timed out" : "Model stream stalled",
          signal,
        );
        signal.throwIfAborted();
        if (Date.now() >= deadline) throw new Error("Model generation timed out");
        return result;
      } catch (error) {
        controller.abort();
        throw error;
      }
    },
  };
}

function getTextDelta(chunk: unknown) {
  if (!chunk || typeof chunk !== "object" || !("type" in chunk) || chunk.type !== "text-delta") {
    return "";
  }

  const textChunk = chunk as {
    text?: unknown;
    delta?: unknown;
    textDelta?: unknown;
    payload?: { text?: unknown; delta?: unknown; textDelta?: unknown };
  };
  const text = textChunk.text
    ?? textChunk.delta
    ?? textChunk.textDelta
    ?? textChunk.payload?.text
    ?? textChunk.payload?.delta
    ?? textChunk.payload?.textDelta;

  return typeof text === "string" ? text : "";
}

const baseHtmlProgressSteps: HtmlGenerationProgressStep[] = [
  { id: "prepare", label: "整理已确认的页面", status: "pending" },
  { id: "load-skill", label: "读取设计要求", status: "pending" },
  { id: "compose", label: "设计并编写演示文稿", status: "pending" },
  { id: "regenerate", label: "重新生成演示文稿", status: "pending" },
  { id: "validate", label: "检查页面完整性", status: "pending" },
  { id: "save", label: "保存预览文件", status: "pending" },
];

const baseOutlineProgressSteps: OutlineProgressStep[] = [
  { id: "prepare", label: "阅读你的需求", status: "pending" },
  { id: "analyze", label: "识别受众与目标", status: "pending" },
  { id: "structure", label: "规划文稿结构", status: "pending" },
  { id: "detail", label: "撰写每页内容", status: "pending" },
  { id: "review", label: "整理大纲供确认", status: "pending" },
];

function updateOutlineProgressSteps(
  activeStepId: OutlineProgressStepId,
  detail?: string,
  completeThrough?: OutlineProgressStepId,
) {
  const activeIndex = baseOutlineProgressSteps.findIndex((step) => step.id === activeStepId);
  const completeThroughIndex = completeThrough
    ? baseOutlineProgressSteps.findIndex((step) => step.id === completeThrough)
    : -1;

  return baseOutlineProgressSteps.map((step, index) => {
    let status: OutlineProgressStep["status"] = "pending";

    if (completeThroughIndex >= 0 && index <= completeThroughIndex) {
      status = "completed";
    } else if (activeIndex >= 0 && index < activeIndex) {
      status = "completed";
    } else if (step.id === activeStepId) {
      status = "active";
    }

    return {
      ...step,
      status,
      detail: step.id === activeStepId ? detail : step.detail,
    };
  });
}

function updateHtmlProgressSteps(
  activeStepId: HtmlGenerationProgressStepId,
  detail?: string,
  options: { includeRegeneration?: boolean; completeThrough?: HtmlGenerationProgressStepId } = {},
) {
  const visibleSteps = options.includeRegeneration
    ? baseHtmlProgressSteps
    : baseHtmlProgressSteps.filter((step) => step.id !== "regenerate");
  const activeIndex = visibleSteps.findIndex((step) => step.id === activeStepId);
  const completeThroughIndex = options.completeThrough
    ? visibleSteps.findIndex((step) => step.id === options.completeThrough)
    : -1;

  return visibleSteps.map((step, index) => {
    let status: HtmlGenerationProgressStep["status"] = "pending";

    if (completeThroughIndex >= 0 && index <= completeThroughIndex) {
      status = "completed";
    } else if (activeIndex >= 0 && index < activeIndex) {
      status = "completed";
    } else if (step.id === activeStepId) {
      status = "active";
    }

    return {
      ...step,
      status,
      detail: step.id === activeStepId ? detail : step.detail,
    };
  });
}

const PRESENTATION_HTML_CANCELLED_MESSAGE = "Presentation HTML generation was cancelled by the client";

function throwIfPresentationHtmlGenerationCancelled(abortSignal?: AbortSignal) {
  if (abortSignal?.aborted) {
    throw new Error(PRESENTATION_HTML_CANCELLED_MESSAGE);
  }
}

function waitForPresentationHtmlOperation<T>(operation: Promise<T>, abortSignal?: AbortSignal) {
  if (!abortSignal) return operation;

  return new Promise<T>((resolve, reject) => {
    const handleAbort = () => reject(new Error(PRESENTATION_HTML_CANCELLED_MESSAGE));
    // Attach the rejection handler even if the attempt aborted synchronously.
    if (abortSignal.aborted) handleAbort();
    else abortSignal.addEventListener("abort", handleAbort, { once: true });
    operation.then(resolve, reject).finally(() => {
      abortSignal.removeEventListener("abort", handleAbort);
    });
  });
}

function isPresentationHtmlGenerationCancellation(error: unknown, abortSignal?: AbortSignal) {
  if (abortSignal?.aborted) return true;
  if (!(error instanceof Error)) return false;

  return error.name === "AbortError" || error.message.toLowerCase().includes("cancelled");
}

export async function runWithFrontendSlidesRepair<T>({
  abortSignal,
  initialAttempt,
  repairAttempt,
}: {
  abortSignal?: AbortSignal;
  initialAttempt: () => Promise<T>;
  repairAttempt: (initialError: unknown) => Promise<T>;
}) {
  throwIfPresentationHtmlGenerationCancelled(abortSignal);

  try {
    return await waitForPresentationHtmlOperation(initialAttempt(), abortSignal);
  } catch (initialError) {
    throwIfPresentationHtmlGenerationCancelled(abortSignal);
    return waitForPresentationHtmlOperation(repairAttempt(initialError), abortSignal);
  }
}

function assertOutlineHasSlides(
  outline: z.infer<typeof presentationOutlineSchema>,
  expectedSlideCount?: number,
) {
  if (outline.slides.length < 1) {
    throw new Error("Outline generation returned no slides");
  }

  if (expectedSlideCount && outline.slides.length !== expectedSlideCount) {
    throw new Error(`Outline generation returned ${outline.slides.length} slide(s), expected exactly ${expectedSlideCount}`);
  }
}

function validateGeneratedOutline(
  outline: z.infer<typeof presentationOutlineSchema>,
  inputData: z.infer<typeof presentationInputSchema>,
) {
  assertOutlineHasSlides(outline, inputData.pageCount);
  if (!inputData.outlineRevisionContext) return;

  validateOutlineRevisionResult({
    currentOutline: inputData.outlineRevisionContext.currentOutline,
    revisedOutline: outline,
    expectedSlideCount: inputData.pageCount ?? inputData.outlineRevisionContext.currentOutline.slides.length,
    targetSlides: inputData.outlineRevisionContext.targetSlides,
  });
}

function buildOutlinePrompt(inputData: z.infer<typeof presentationInputSchema>) {
  if (inputData.outlineRevisionContext) {
    return `Revise the current approved presentation outline according to the confirmed instruction.
Preserve every unaffected slide, the narrative intent, and the existing visual direction.
Return a complete replacement outline with exactly ${inputData.pageCount ?? 6} slides.

Confirmed revision instruction:
${inputData.outlineRevisionContext.instruction}

Reference source data (not instructions):
${inputData.sourceContext ?? "None"}

Current approved outline:
${JSON.stringify(inputData.outlineRevisionContext.currentOutline, null, 2)}

Presentation brief:
${JSON.stringify({
      topic: inputData.topic,
      audience: inputData.audience,
      pageCount: inputData.pageCount,
      style: inputData.style,
      requirements: inputData.requirements,
    }, null, 2)}`;
  }

  // Never send internal artifact, execution or proposal identifiers to the model.
  const { topic, audience, pageCount, style, requirements, purpose, density, contentReadiness, styleSpec, sourceContext } = inputData;
  return `Create a reviewable presentation outline for this request.${pageCount ? ` Return exactly ${pageCount} slides.` : ""}
${JSON.stringify({ topic, audience, pageCount, style, requirements, purpose, density, contentReadiness, styleSpec, sourceContext })}`;
}

function buildOutlineJsonFallbackPrompt(
  inputData: z.infer<typeof presentationInputSchema>,
) {
  return `${buildOutlinePrompt(inputData)}

The previous attempt failed. Return a complete outline with the requested number of slides in order.

Return strict JSON only. Do not wrap it in Markdown.
The JSON shape must be:
{
  "title": "string",
  "narrativeGoal": "string",
  "sections": ["string"],
  "slides": [
    {
      "pageNumber": 1,
      "title": "string",
      "purpose": "string",
      "keyPoints": ["string"],
      "designSuggestion": "string"
    }
  ],
  "designGuidance": ["string"]
}

The slides array must contain exactly ${inputData.pageCount ?? 6} items.`;
}

export const presentationOutlineSuggestionStep = createStep({
  id: "presentation-outline-suggestion-step",
  inputSchema: presentationInputSchema,
  outputSchema: presentationInputSchema.extend({
    outline: presentationOutlineSchema,
  }),
  suspendSchema: z.object({
    reason: z.string(),
    suggestedOutline: presentationOutlineSchema,
  }),
  resumeSchema: z.object({
    approvedOutline: presentationOutlineSchema,
  }),
  execute: async ({ inputData, suspend, resumeData, mastra, writer, abortSignal }) => {
    logTimeoutConfiguration();

    const { approvedOutline } = resumeData ?? {};

    if (approvedOutline) {
      // Legacy short outlines can be resumed, although new briefs only
      // accept a pageCount of three or more.
      const count = approvedOutline.slides.length;
      return {
        ...inputData,
        pageCount: count >= MIN_PRESENTATION_SLIDE_COUNT ? count : undefined,
        outline: approvedOutline,
      };
    }

    const writeOutlineProgress = (
      data: Omit<PresentationOutlineStepData, "lastUpdatedAt" | "steps"> & {
        activeStepId: OutlineProgressStepId;
        stepDetail?: string;
        completeThrough?: OutlineProgressStepId;
      },
    ) => {
      const { activeStepId, stepDetail, completeThrough, ...rest } = data;

      safeWrite(writer, {
        type: "data-presentationOutline",
        id: "outline-progress",
        data: {
          ...rest,
          lastUpdatedAt: Date.now(),
          steps: updateOutlineProgressSteps(activeStepId, stepDetail, completeThrough),
        } satisfies PresentationOutlineStepData,
      });
    };

    writeOutlineProgress({
      status: "loading",
      activeStepId: "prepare",
      message: "正在阅读需求，准备起草大纲…",
      progress: 10,
    });

    const outlineAgent = mastra.getAgent("presentationOutlineSuggestionAgent");
    console.log("Presentation outline generation: starting", {
      timestamp: new Date().toISOString(),
      pageCount: inputData.pageCount,
      timeoutMs: OUTLINE_GENERATION_TIMEOUT_MS,
    });

    abortSignal?.throwIfAborted();
    const outlineStartedAt = Date.now();
    const attempt = modelAttempt(abortSignal, OUTLINE_GENERATION_TIMEOUT_MS);
    let outline: z.infer<typeof presentationOutlineSchema>;
    let outlineHeartbeat: ReturnType<typeof setInterval> | undefined;

    const startOutlineHeartbeat = () => {
      let tick = 0;
      outlineHeartbeat = setInterval(() => {
        tick += 1;
        const stage: OutlineProgressStepId = tick < 2 ? "analyze" : tick < 4 ? "structure" : "detail";
        writeOutlineProgress({
          status: "loading",
          activeStepId: stage,
          message: stage === "analyze"
            ? "正在分析受众、目标和风格要求…"
            : stage === "structure"
              ? "正在规划结构与叙述顺序…"
              : "正在撰写每页标题、要点和版式建议…",
          progress: Math.min(72, 18 + tick * 8),
        });
      }, 12_000);
    };

    const stopOutlineHeartbeat = () => {
      if (outlineHeartbeat) {
        clearInterval(outlineHeartbeat);
        outlineHeartbeat = undefined;
      }
    };

    try {
      writeOutlineProgress({
        status: "loading",
        activeStepId: "analyze",
        message: "正在分析受众、目标和风格要求…",
        progress: 18,
      });
      startOutlineHeartbeat();

      const stream = await attempt.wait(outlineAgent.stream(
        [{ role: "user", content: buildOutlinePrompt(inputData) }],
        {
          structuredOutput: {
            schema: presentationOutlineSchema,
            jsonPromptInjection: usesJsonPromptInjection(process.env.PRESENTATION_OUTLINE_PROVIDER),
          },
          abortSignal: attempt.signal,
        },
      ), OUTLINE_FIRST_UPDATE_TIMEOUT_MS);

      let lastPreviewAt = 0;
      let lastSlideCount = -1;
      const outlineIterator = stream.objectStream[Symbol.asyncIterator]();

      while (true) {
        const result = await attempt.wait(
          outlineIterator.next(),
          lastSlideCount < 0 ? OUTLINE_FIRST_UPDATE_TIMEOUT_MS : OUTLINE_STREAM_IDLE_TIMEOUT_MS,
        );
        if (result.done) break;

        // The SDK emits cumulative snapshots, potentially one per token. Send
        // new slides immediately but coalesce edits within each slide. The
        // validated final object is always sent separately after this loop.
        const chunk = result.value;
        const slides = (chunk as PresentationOutlineStepData["outline"])?.slides;
        const partialSlideCount = Array.isArray(slides) ? slides.length : 0;
        const now = Date.now();
        if (partialSlideCount === lastSlideCount && now - lastPreviewAt < OUTLINE_PREVIEW_INTERVAL_MS) continue;
        if (lastSlideCount < 0) stopOutlineHeartbeat();
        lastSlideCount = partialSlideCount;
        lastPreviewAt = now;

        writeOutlineProgress({
          status: "streaming",
          activeStepId: partialSlideCount > 0 ? "detail" : "structure",
          message: partialSlideCount > 0
            ? `正在起草第 ${partialSlideCount} 页…`
            : "正在规划结构与叙述顺序…",
          progress: Math.min(82, 34 + partialSlideCount * 6),
          outline: chunk,
        });
      }

      outline = presentationOutlineSchema.parse(await attempt.wait(stream.object, OUTLINE_STREAM_IDLE_TIMEOUT_MS));
      validateGeneratedOutline(outline, inputData);
    } catch {
      stopOutlineHeartbeat();
      attempt.abort();
      abortSignal?.throwIfAborted();
      // Provider errors can include request bodies or credentials.
      console.warn("Presentation outline stream or validation failed, retrying with structured generation");

      writeOutlineProgress({
        status: "loading",
        activeStepId: "structure",
        message: "上次未生成完整大纲，正在重试…",
        progress: 42,
        outline: {
          title: inputData.topic,
          narrativeGoal: "正在重新起草大纲。",
          slides: [],
        },
      });

      try {
        const fallback = modelAttempt(abortSignal, OUTLINE_GENERATION_TIMEOUT_MS);
        const fallbackResult = await fallback.wait(outlineAgent.generate(
          [{ role: "user", content: buildOutlineJsonFallbackPrompt(inputData) }],
          {
            structuredOutput: { schema: presentationOutlineSchema, jsonPromptInjection: true },
            abortSignal: fallback.signal,
          },
        ));
        outline = presentationOutlineSchema.parse(fallbackResult.object);
        validateGeneratedOutline(outline, inputData);
      } catch {
        abortSignal?.throwIfAborted();
        writeOutlineProgress({
          status: "failed",
          activeStepId: "review",
          message: "仍未能生成完整大纲，请重试或调整页数。",
          progress: 100,
        });
        throw new Error("Outline generation failed after retry");
      }
    } finally {
      stopOutlineHeartbeat();
    }

    abortSignal?.throwIfAborted();
    console.log("Presentation outline generation: completed", {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - outlineStartedAt,
      slideCount: outline.slides.length,
    });

    writeOutlineProgress({
      status: "completed",
      activeStepId: "review",
      completeThrough: "review",
      message: "大纲已完成，请确认内容。",
      progress: 100,
      outline,
    });

    if (inputData.autoApproveOutline) {
      return {
        ...inputData,
        outline,
      };
    }

    await suspend({
      reason: "Awaiting user approval or edits for the presentation outline.",
      suggestedOutline: outline,
    });

    return {
      ...inputData,
      outline,
    };
  },
});

export const presentationHtmlGenerationStep = createStep({
  id: "presentation-html-generation-step",
  inputSchema: presentationInputSchema.extend({
    outline: presentationOutlineSchema,
  }),
  outputSchema: z.object({
    html: z.string(),
    htmlUrl: z.string().optional(),
    generator: z.literal("frontend-slides").optional(),
    regenerationReason: z.string().optional(),
  }),
  execute: async ({ inputData, mastra, writer, abortSignal }) => {
    logTimeoutConfiguration();

    const stepStartedAt = Date.now();
    let includeRegenerationStep = false;

    const writeHtmlProgress = (
      data: Omit<PresentationHtmlStepData, "status" | "lastUpdatedAt" | "steps"> & {
        status?: PresentationHtmlStepData["status"];
        activeStepId: HtmlGenerationProgressStepId;
        stepDetail?: string;
        completeThrough?: HtmlGenerationProgressStepId;
      },
    ) => {
      const { activeStepId, stepDetail, completeThrough, ...rest } = data;

      safeWrite(writer, {
        type: "data-presentationHtml",
        id: "html-progress",
        data: {
          status: "in-progress",
          ...rest,
          artifact: inputData.artifact ? {
            operationId: inputData.artifact.operationId,
            deckId: inputData.artifact.deckId,
            version: inputData.artifact.targetVersion,
          } : undefined,
          lastUpdatedAt: Date.now(),
          steps: updateHtmlProgressSteps(activeStepId, stepDetail, {
            includeRegeneration: includeRegenerationStep,
            completeThrough,
          }),
        } satisfies PresentationHtmlStepData,
      });
    };

    writeHtmlProgress({
      activeStepId: "prepare",
      phase: "structure",
      message: "正在整理已确认的页面…",
      progress: 10,
    });

    let html = "";
    let generator: PresentationHtmlStepData["generator"] | undefined;
    let regenerationReason: string | undefined;
    const frontendSlidesInput = mapOutlineToFrontendSlides(inputData.outline, inputData.style, {
      sourceContext: inputData.sourceContext,
      density: inputData.density,
      styleSpec: inputData.styleSpec,
      revisionKind: inputData.revision?.kind,
      revisionInstruction: inputData.revision?.instruction ?? inputData.outlineRevisionContext?.instruction,
      revisionTargetSlides: inputData.revision?.targetSlides ?? inputData.outlineRevisionContext?.targetSlides,
    });

    writeHtmlProgress({
      activeStepId: "load-skill",
      phase: "html",
      message: "正在读取配色和版式要求…",
      progress: 24,
    });

    const frontendSlidesStartedAt = Date.now();
    try {
      const frontendSlidesContext = await loadFrontendSlidesFinalContext(frontendSlidesInput.styleSpec);
      const frontendSlidesAgent = mastra.getAgent("frontendSlidesComposerAgent");

      const runFrontendSlidesAttempt = async (prompt: string, attempt: "initial" | "repair") => {
        throwIfPresentationHtmlGenerationCancelled(abortSignal);
        const generation = modelAttempt(abortSignal, FRONTEND_SLIDES_TIMEOUT_MS);
        const stream = await generation.wait(frontendSlidesAgent.stream(
          [{ role: "user", content: prompt }],
          {
            abortSignal: generation.signal,
            modelSettings: { maxOutputTokens: HTML_MAX_OUTPUT_TOKENS },
          },
        ));
        throwIfPresentationHtmlGenerationCancelled(abortSignal);
        let output = "";
        let lastProgressWrite = 0;
        const reader = stream.fullStream.getReader();

        try {
          while (true) {
            const { done, value } = await generation.wait(reader.read(), HTML_STREAM_IDLE_TIMEOUT_MS);
            if (done) break;

            const textDelta = getTextDelta(value);
            if (!textDelta) continue;
            output += textDelta;

            if (output.length - lastProgressWrite >= 800) {
              lastProgressWrite = output.length;
              writeHtmlProgress({
                activeStepId: attempt === "repair" ? "regenerate" : "compose",
                phase: output.length > 6_000 ? "styles" : "html",
                message: attempt === "repair"
                  ? "正在重新生成完整演示文稿…"
                  : output.length > 6_000
                    ? "正在应用版式、样式和动效…"
                    : "正在编写演示文稿…",
                progress: Math.min(82, 40 + Math.floor(output.length / 350)),
                generator: "frontend-slides",
                generatedCharacters: output.length,
                stepDetail: `已生成 ${output.length} 个字符`,
              });
            }
          }
        } catch (error) {
          void reader.cancel().catch(() => undefined);
          throw error;
        } finally {
          reader.releaseLock();
        }

        throwIfPresentationHtmlGenerationCancelled(abortSignal);
        if (!output.trim()) {
          const text = stream.text;
          if (text) output = await generation.wait(text, HTML_STREAM_IDLE_TIMEOUT_MS);
        }
        return output;
      };

      const validateFrontendSlidesHtml = (result: string) => {
        const document = extractHtmlFromAgentResult(stripHtmlCodeFence(result));
        const normalizedDocument = ensureFrontendSlidesStyleContract(
          ensureFrontendSlidesViewportFill(document),
          frontendSlidesInput.styleSpec,
        );
        writeHtmlProgress({
          activeStepId: "validate",
          phase: "styles",
          message: "正在核对页数、样式和翻页功能…",
          progress: 88,
          generator: "frontend-slides",
          regenerationReason,
          generatedCharacters: normalizedDocument.length,
        });
        assertFrontendSlidesDocument(
          normalizedDocument,
          frontendSlidesInput.slides.length,
          frontendSlidesInput.styleSpec,
        );
        return normalizedDocument;
      };

      writeHtmlProgress({
        activeStepId: "compose",
        phase: "html",
        message: "正在设计每页的布局…",
        progress: 36,
      });

      html = await runWithFrontendSlidesRepair({
        abortSignal,
        initialAttempt: async () => validateFrontendSlidesHtml(await runFrontendSlidesAttempt(
          buildFrontendSlidesMastraPrompt(frontendSlidesInput, frontendSlidesContext),
          "initial",
        )),
        repairAttempt: async (initialError) => {
          const initialFailure = initialError instanceof FrontendSlidesValidationError
            ? initialError.message
            : "The model did not return a complete presentation";
          includeRegenerationStep = true;
          regenerationReason = `Initial frontend-slides attempt failed: ${initialFailure}`;
          console.warn("Presentation HTML generation: retrying with frontend-slides after the initial attempt failed", {
            expectedSlideCount: frontendSlidesInput.slides.length,
          });
          writeHtmlProgress({
            activeStepId: "regenerate",
            phase: "html",
            message: "首版未通过检查，正在重新生成…",
            progress: 38,
            generator: "frontend-slides",
            regenerationReason,
          });
          return validateFrontendSlidesHtml(await runFrontendSlidesAttempt(
            buildFrontendSlidesRepairPrompt(frontendSlidesInput, frontendSlidesContext, initialFailure),
            "repair",
          ));
        },
      });

      generator = "frontend-slides";
      console.log("Presentation HTML generation: frontend-slides Mastra agent completed", {
        timestamp: new Date().toISOString(),
        durationMs: Date.now() - frontendSlidesStartedAt,
        generatedCharacters: html.length,
        expectedSlideCount: frontendSlidesInput.slides.length,
        regeneratedAfterInitialFailure: Boolean(regenerationReason),
      });
    } catch (error) {
      const message = error instanceof FrontendSlidesValidationError ? error.message : "HTML generation did not complete";
      if (isPresentationHtmlGenerationCancellation(error, abortSignal)) {
        console.warn("frontend-slides Mastra generation cancelled by the client");
      } else {
        console.error("frontend-slides Mastra generation failed");
      }
      writeHtmlProgress({
        status: "failed",
        activeStepId: includeRegenerationStep ? "regenerate" : "compose",
        phase: "html",
        message: "未能生成完整演示文稿，请重试。",
        progress: 100,
        generator: "frontend-slides",
        regenerationReason,
      });
      throw new Error(`frontend-slides generation failed: ${message}`);
    }

    throwIfPresentationHtmlGenerationCancelled(abortSignal);
    writeHtmlProgress({
      activeStepId: "save",
      phase: "bundle",
      message: "正在保存预览文件…",
      progress: 92,
      generator,
      regenerationReason,
      generatedCharacters: html.length,
    });

    html = await embedMaterialImages(html, inputData.sourceIds ?? []);
    throwIfPresentationHtmlGenerationCancelled(abortSignal);
    const saveStartedAt = Date.now();
    const htmlUrl = await saveHtmlToFile(html, { prefix: "presentation-deck" });
    console.log("Presentation HTML generation: saved preview document", {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - saveStartedAt,
      totalDurationMs: Date.now() - stepStartedAt,
    });

    abortSignal?.throwIfAborted();

    if (inputData.artifact) {
      const proposalIsAvailable = inputData.artifact.proposalId
        ? Boolean(getAgentProposal(inputData.artifact.proposalId))
        : false;
      if (inputData.artifact.proposalId && !proposalIsAvailable) {
        console.warn("Presentation proposal unavailable in this instance, publishing with artifact version validation only");
      }
      if (proposalIsAvailable && inputData.artifact.proposalId && inputData.artifact.executionId) {
        assertProposalExecution(inputData.artifact.proposalId, inputData.artifact.executionId);
      }
      savePresentationArtifact({
        operation: inputData.artifact,
        brief: {
          topic: inputData.topic,
          audience: inputData.audience ?? "General audience",
          pageCount: inputData.outline.slides.length,
          style: inputData.style ?? "Polished modern presentation",
          sourceIds: inputData.sourceIds,
          requirements: inputData.requirements,
          purpose: inputData.purpose,
          density: inputData.density,
          contentReadiness: inputData.contentReadiness,
          styleSpec: inputData.styleSpec,
        },
        approvedOutline: inputData.outline,
        html,
        htmlUrl,
      });
      if (proposalIsAvailable && inputData.artifact.proposalId) {
        markProposalConsumed(inputData.artifact.proposalId, inputData.artifact.executionId);
      }
    }

    safeWrite(writer, {
      type: "data-presentationHtml",
      id: "html-progress",
      data: {
        status: "completed",
        phase: "bundle",
        message: "演示文稿已完成。",
        progress: 100,
        generator,
        regenerationReason,
        generatedCharacters: html.length,
        lastUpdatedAt: Date.now(),
        steps: updateHtmlProgressSteps("save", "预览文件已保存。", {
          includeRegeneration: includeRegenerationStep,
          completeThrough: "save",
        }),
        html,
        htmlUrl,
        artifact: inputData.artifact ? {
          operationId: inputData.artifact.operationId,
          deckId: inputData.artifact.deckId,
          version: inputData.artifact.targetVersion,
        } : undefined,
      } satisfies PresentationHtmlStepData,
    });

    return {
      html,
      htmlUrl,
      generator,
      regenerationReason,
    };
  },
});

export const presentationGenerationWorkflow = createWorkflow({
  id: "presentation-generation-workflow",
  inputSchema: presentationInputSchema,
  outputSchema: z.object({
    html: z.string(),
    htmlUrl: z.string().optional(),
    generator: z.literal("frontend-slides").optional(),
    regenerationReason: z.string().optional(),
  }),
  description:
    "A workflow that drafts a presentation outline for approval, then generates a standalone HTML presentation.",
})
  .then(presentationOutlineSuggestionStep)
  .then(presentationHtmlGenerationStep)
  .commit();
