"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { MIN_PRESENTATION_SLIDE_COUNT } from "@/src/utils/structure-revision-page-count";
import { moveSlide, type SlideOutlineItem } from "./presentation-outline-utils";

export interface ReviewControls {
  update: (slides: SlideOutlineItem[] | null) => void;
  generate: () => void;
  canGenerate: boolean;
  edited: boolean;
}

function SlideCard({ slide, index, slides, update, count }: {
  count: number;
  slide: SlideOutlineItem; index: number; slides: SlideOutlineItem[]; update: ReviewControls["update"];
}) {
  const [editing, setEditing] = useState(false);
  const change = (patch: Partial<SlideOutlineItem>) => update(slides.map((item, i) => i === index ? { ...item, ...patch } : item));
  const number = index + 1;
  const keep = slide.selected && count <= MIN_PRESENTATION_SLIDE_COUNT;
  const toggle = slide.selected ? "移除" : "恢复";

  return (
    <article className={`rounded-xl border border-border-light p-4 sm:p-5 ${slide.selected ? "bg-white" : "bg-bg-secondary"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm font-semibold tabular-nums text-accent-terracotta">{String(number).padStart(2, "0")}</span>
        {slide.selected && <>
          <button type="button" className="slide-action" aria-label={`上移第 ${number} 页`} disabled={!index} onClick={() => update(moveSlide(slides, index, -1))}><ArrowUp className="size-4" /></button>
          <button type="button" className="slide-action" aria-label={`下移第 ${number} 页`} disabled={number === slides.length} onClick={() => update(moveSlide(slides, index, 1))}><ArrowDown className="size-4" /></button>
          <button type="button" className="slide-action" aria-label={`${editing ? "收起" : "编辑"}第 ${number} 页`} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? <Check className="size-4" /> : <Pencil className="size-4" />}
          </button>
        </>}
        <button type="button" className="slide-action" disabled={keep} aria-label={`${toggle}第 ${number} 页`} title={keep ? "至少保留 3 页" : toggle} onClick={() => change({ selected: !slide.selected })}>
          {slide.selected ? <Trash2 className="size-4" /> : <Undo2 className="size-4" />}
        </button>
      </div>
      {editing && slide.selected ? (
        <div className="mt-3 grid gap-3 text-sm">
          <label>标题<input className="input mt-1" value={slide.title} aria-invalid={!slide.title.trim()} onChange={e => change({ title: e.target.value })} /></label>
          {!slide.title.trim() && <p role="alert" className="text-error">请补充本页标题</p>}
          <label>核心信息<textarea className="input mt-1" rows={2} value={slide.purpose ?? ""} onChange={e => change({ purpose: e.target.value })} /></label>
          <label>要点（每行一条）<textarea className="input mt-1" rows={4} value={slide.keyPoints?.join("\n") ?? ""} onChange={e => change({ keyPoints: e.target.value.split("\n") })} /></label>
          <button type="button" onClick={() => setEditing(false)} disabled={!slide.title.trim()} className="justify-self-end rounded-lg bg-text-primary px-4 py-2 text-white disabled:opacity-50">完成编辑</button>
        </div>
      ) : (
        <div className="mt-2 [overflow-wrap:anywhere]">
          <h3 className={`text-lg font-semibold ${slide.selected ? "" : "text-text-muted line-through"}`}>{slide.title || "请填写标题"}</h3>
          {slide.selected && <div className="mt-2 space-y-2 text-sm leading-6 text-text-secondary">
            <p>{slide.purpose}</p>
            <ul className="list-disc pl-5">{slide.keyPoints?.map((point, i) => point.trim() && <li key={i}>{point}</li>)}</ul>
            {slide.designSuggestion && <details><summary>版式建议</summary>{slide.designSuggestion}</details>}
          </div>}
        </div>
      )}
    </article>
  );
}

export function OutlineEditor({ slides, controls }: { slides: SlideOutlineItem[]; controls: ReviewControls }) {
  const count = slides.filter(item => item.selected).length;
  return (
    <div className="mx-auto max-w-4xl px-4 pb-8 sm:px-7">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-bg-primary py-4">
        <h2 className="mr-auto text-lg font-semibold">确认大纲 · {count} 页</h2>
        {controls.edited && <button type="button" className="flex items-center gap-1 text-sm" onClick={() => controls.update(null)}><RotateCcw className="size-4" />还原大纲</button>}
        <button type="button" disabled={!controls.canGenerate} onClick={controls.generate} className="rounded-lg bg-accent-terracotta px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">生成演示文稿</button>
      </div>
      <p className="mb-4 text-sm text-text-secondary">可直接编辑、调序或移除页面，至少保留 3 页。更改会随确认一起提交。</p>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {slides.map((slide, index) => <SlideCard key={slide.id} {...{ slide, slides, index, count }} update={controls.update} />)}
      </div>
    </div>
  );
}
