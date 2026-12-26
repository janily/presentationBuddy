"use client";

import { CheckCircle2, Circle, FileCode2, LayoutTemplate, Loader2, Sparkles } from "lucide-react";
import { StyleGallery } from "./style-gallery";
import { OutlineEditor, type ReviewControls } from "./outline-editor";
import HtmlPreview from "./html-preview";
import type { HtmlGenerationStepData, OutlineStepData } from "@/src/types/presentation-workflow";
import type { SlideOutlineItem } from "./presentation-outline-utils";
import type { FrontendSlidesStylePreview, FrontendSlidesStyleSpec } from "@/src/services/frontend-slides/style-catalog";

type PreviewPaneStep = "brief" | "outlining" | "review" | "generating" | "preview";

interface PresentationPreviewPaneProps {
  step?: PreviewPaneStep;
  currentStep?: PreviewPaneStep;
  html?: string;
  generatedHtml?: string;
  outline: SlideOutlineItem[];
  outlineGeneration?: OutlineStepData;
  htmlGeneration?: HtmlGenerationStepData;
  preservePreviewDuringGeneration?: boolean;
  stylePreviews?: FrontendSlidesStylePreview[];
  selectedStyleId?: string;
  isDiscoveringStyles?: boolean;
  onDismissStyle?: () => void;
  onPickStyle: (style: FrontendSlidesStyleSpec | null) => void;
  onConfirmStyle: () => void;
  busy: boolean;
  review?: ReviewControls;
}

const generationSteps = [
  { id: "structure", text: "正在组织已选定的幻灯片…", icon: LayoutTemplate },
  { id: "html", text: "正在编写语义化 HTML…", icon: FileCode2 },
  { id: "styles", text: "正在应用演示样式…", icon: Sparkles },
  { id: "bundle", text: "正在准备预览文档…", icon: FileCode2 },
] as const;

function WorkflowStepList({ steps }: { steps: Array<{ id: string; label: string; status: "pending" | "active" | "completed"; detail?: string }> }) {
  return (
    <div className="grid gap-3">
      {steps.map((step) => {
        const StepStateIcon = step.status === "completed" ? CheckCircle2 : step.status === "active" ? Loader2 : Circle;

        return (
          <div
            key={step.id}
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${
              step.status === "pending"
                ? "border-[var(--border-light)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                : "border-[var(--accent-terracotta)]/25 bg-[var(--accent-terracotta)]/5 text-[var(--text-primary)]"
            }`}
          >
            <StepStateIcon className={`mt-0.5 h-4 w-4 shrink-0 ${
              step.status === "completed"
                ? "text-emerald-600"
                : step.status === "active"
                  ? "animate-spin text-[var(--accent-terracotta)]"
                  : "text-[var(--border-medium)]"
            }`} />
            <div className="min-w-0">
              <p className="text-sm font-medium">{step.label}</p>
              {step.detail && step.status === "active" ? (
                <p className="mt-1 text-sm text-[var(--text-muted)]">{step.detail}</p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function OutlineProgress({ outlineGeneration }: { outlineGeneration?: OutlineStepData }) {
  const progress = outlineGeneration?.progress ?? 12;
  const message = outlineGeneration?.message ?? "正在准备大纲工作流…";
  const steps = outlineGeneration?.steps ?? [
    { id: "prepare", label: "正在阅读你的需求", status: "active" as const },
    { id: "analyze", label: "识别受众与目标", status: "pending" as const },
    { id: "structure", label: "规划整体结构", status: "pending" as const },
    { id: "detail", label: "撰写每页详细内容", status: "pending" as const },
    { id: "review", label: "准备大纲供确认", status: "pending" as const },
  ];

  return (
    <div className="rounded-3xl border border-[var(--border-light)] bg-white/90 p-6 shadow-sm">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-terracotta)]/10 text-[var(--accent-terracotta)]">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-semibold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-fraunces), Georgia, serif" }}>
            正在起草大纲…
          </h3>
          <p className="mt-2 text-[var(--text-secondary)]">{message}</p>
          <div className="mt-5 h-2 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
            <div className="h-full rounded-full bg-[var(--accent-terracotta)] transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-sm text-[var(--text-muted)]">{progress}% 已完成</p>
        </div>
      </div>
      <div className="mt-6">
        <WorkflowStepList steps={steps} />
      </div>
    </div>
  );
}

function OutlinePreview({ outline, isLoading, outlineGeneration }: { outline: SlideOutlineItem[]; isLoading: boolean; outlineGeneration?: OutlineStepData }) {
  return (
    <div className="min-h-full bg-[linear-gradient(135deg,#faf7f1_0%,#fff_60%,#f7efe5_100%)] p-6">
      <div className="mx-auto max-w-5xl space-y-4 pb-8">
        <div className="rounded-3xl border border-[var(--border-light)] bg-white/85 p-6 shadow-sm backdrop-blur">
          <h2 className="text-2xl font-semibold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-fraunces), Georgia, serif" }}>
            {isLoading ? "正在起草大纲…" : `大纲预览（${outline.length} 页）`}
          </h2>
        </div>
        {isLoading && outline.length === 0 ? <OutlineProgress outlineGeneration={outlineGeneration} /> : null}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {outline.map((slide, index) => (
            <article key={slide.id} className="min-h-44 rounded-2xl border border-[var(--border-light)] bg-white/90 p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-3">
                <span className="rounded-full bg-[var(--accent-terracotta)]/10 px-3 py-1 text-xs font-semibold text-[var(--accent-terracotta)]">{index + 1}</span>
                {isLoading ? <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent-terracotta)]" /> : null}
              </div>
              <h3 className="text-lg font-semibold text-[var(--text-primary)]">{slide.title}</h3>
              <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">{slide.purpose || slide.notes}</p>
              {slide.keyPoints?.length ? (
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--text-secondary)]">
                  {slide.keyPoints.map((point, pointIndex) => <li key={pointIndex}>{point}</li>)}
                </ul>
              ) : null}
              {slide.designSuggestion ? (
                <details className="mt-4 border-t border-[var(--border-light)] pt-3 text-sm text-[var(--text-muted)]">
                  <summary className="cursor-pointer">查看版式建议</summary>
                  <p className="mt-2 leading-6">{slide.designSuggestion}</p>
                </details>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

function GenerationProgress({ htmlGeneration }: { htmlGeneration?: HtmlGenerationStepData }) {
  const activeIndex = htmlGeneration?.phase ? Math.max(0, generationSteps.findIndex((step) => step.id === htmlGeneration.phase)) : 0;
  const progress = htmlGeneration?.progress ?? 25;
  const ActiveIcon = generationSteps[activeIndex]?.icon ?? Sparkles;
  const progressSteps = htmlGeneration?.steps ?? [];
  const generatorLabel = htmlGeneration?.generator === "frontend-slides" ? "frontend-slides" : null;

  return (
    <div className="flex min-h-full items-center justify-center bg-[linear-gradient(135deg,#faf7f1_0%,#fff_56%,#f7efe5_100%)] p-8">
      <div className="w-full max-w-xl rounded-3xl border border-[var(--border-light)] bg-[var(--bg-card)]/95 p-8 shadow-lg backdrop-blur">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-terracotta)]/10 text-[var(--accent-terracotta)]">
          <ActiveIcon className="h-7 w-7 animate-pulse" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-3xl font-semibold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-fraunces), Georgia, serif" }}>
            正在生成你的演示文稿…
          </h2>
          <p className="mt-3 text-[var(--text-secondary)]">{htmlGeneration?.message ?? generationSteps[activeIndex]?.text}</p>
          {generatorLabel ? (
            <div className="mt-4 rounded-2xl border border-[var(--border-light)] bg-white/70 px-4 py-3 text-sm text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">生成器</span> {generatorLabel}
              {htmlGeneration?.regenerationReason ? (
                <p className="mt-1 text-[var(--text-muted)]">首次生成未通过完整性检查，已使用 frontend-slides 重新生成。</p>
              ) : null}
            </div>
          ) : null}
          <div className="mt-6 h-2 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
            <div className="h-full rounded-full bg-[var(--accent-terracotta)] transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-3 text-sm text-[var(--text-muted)]">{progress}% 已完成</p>
          {progressSteps.length > 0 ? (
            <div className="mt-6 grid gap-3">
              <WorkflowStepList steps={progressSteps} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function PresentationPreviewPane({ step, currentStep, html, generatedHtml, outline, outlineGeneration, htmlGeneration, preservePreviewDuringGeneration = false, stylePreviews = [], selectedStyleId, isDiscoveringStyles = false, onDismissStyle, onPickStyle, onConfirmStyle, busy, review }: PresentationPreviewPaneProps) {
  const activeStep = currentStep ?? step ?? "brief";
  const activeHtml = generatedHtml ?? html ?? "";

  if (isDiscoveringStyles) {
    return <div role="status" className="grid h-full place-items-center text-text-secondary">正在载入风格…</div>;
  }

  if (stylePreviews.length) {
    return (
      <StyleGallery key={stylePreviews[0].style.id} selected={selectedStyleId} onPick={onPickStyle} disabled={busy}
        discovery={{ previews: stylePreviews, confirm: onConfirmStyle, dismiss: onDismissStyle }} />
    );
  }

  if (activeStep === "preview" && activeHtml) {
    return <HtmlPreview html={activeHtml} />;
  }

  if (activeStep === "generating") {
    if (preservePreviewDuringGeneration && activeHtml) {
      return (
        <div className="relative h-full min-h-0 overflow-hidden">
          <HtmlPreview html={activeHtml} />
          <div className="absolute left-1/2 top-4 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-[var(--border-light)] bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-terracotta)]" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)]">正在生成新版本</p>
              <p className="truncate text-xs text-[var(--text-muted)]">{htmlGeneration?.message ?? "正在保留当前预览并应用修改…"}</p>
            </div>
          </div>
        </div>
      );
    }

    return <GenerationProgress htmlGeneration={htmlGeneration} />;
  }

  if (activeStep === "review" && review) {
    return <OutlineEditor controls={review} slides={outline} />;
  }

  if (activeStep === "outlining" || (activeStep === "review" && outline.length)) {
    return <OutlinePreview outline={outline} isLoading={activeStep === "outlining"} outlineGeneration={outlineGeneration} />;
  }

  return <StyleGallery key="home" selected={selectedStyleId} onPick={onPickStyle} disabled={busy} />;
}
