"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, LayoutTemplate } from "lucide-react";
import type { FrontendSlidesStyleSpec } from "@/src/services/frontend-slides/style-schema";

const examples = [
  ["vintage-editorial", "Vintage Editorial", "复古编辑"],
  ["dark-botanical", "Dark Botanical", "暗色植物"],
  ["electric-studio", "Electric Studio", "电光蓝"],
  ["notebook-tabs", "Notebook Tabs", "手账索引"],
  ["split-pastel", "Split Pastel", "柔和拼色"],
  ["swiss-modern", "Swiss Modern", "瑞士现代"],
];

export function StyleGallery({ selected, onPick, disabled }: {
  selected?: string;
  onPick: (style: FrontendSlidesStyleSpec | null) => void;
  disabled: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [id, name, label] = examples[index];
  const [failed, setFailed] = useState(false);
  const move = (delta: number) => setIndex((index + delta + examples.length) % examples.length);
  async function pick() {
    if (selected === id) return onPick(null);
    try {
      const { getFrontendSlideStyle } = await import("@/src/services/frontend-slides/style-catalog");
      onPick(getFrontendSlideStyle(id) ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="studio-gallery flex min-h-full flex-col justify-center px-5 py-7 sm:px-10 lg:px-[5%]">
      <div className="mx-auto w-full max-w-[min(1080px,108dvh)]">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold"><LayoutTemplate className="size-[18px] text-accent-terracotta" />风格预览</h2>
          <div className="flex items-center gap-3">
            <span className="text-sm tabular-nums text-text-secondary">0{index+1} &nbsp;/&nbsp; 0{examples.length}</span>
            <button type="button" aria-label="上一种风格" onClick={() => move(-1)} className="gallery-arrow"><ArrowLeft className="size-4" /></button>
            <button type="button" aria-label="下一种风格" onClick={() => move(1)} className="gallery-arrow"><ArrowRight className="size-4" /></button>
          </div>
        </div>
        <Image src={`/style-previews/${id}.svg`} width={960} height={540} unoptimized loading="eager" alt={`${name} 封面示例`} className="aspect-video w-full rounded-lg shadow-[0_10px_30px_#39261412,0_1px_4px_#39261412]" />
        <div className="my-5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex flex-wrap items-baseline gap-x-3 text-lg font-semibold" aria-live="polite">{name}<span className="text-sm font-normal text-text-secondary">{label}</span></h3>
          <button type="button" disabled={disabled} onClick={pick} aria-pressed={selected === id} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-medium bg-white px-4 text-sm font-semibold hover:border-accent-terracotta hover:text-accent-terracotta disabled:opacity-50">
            {selected === id ? <><Check className="size-4" />已选用 · 取消</> : "选用此风格"}
          </button>
        </div>
        {failed && <p role="alert">未能加载风格，请重试。</p>}
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {examples.map(([key, title], i) => (
            <button type="button" key={key} aria-pressed={index === i} onClick={() => setIndex(i)}
              className={`relative rounded-sm outline-offset-3 transition hover:-translate-y-0.5 ${index === i ? "outline-2 outline-accent-terracotta" : "shadow-sm"}`}>
              <Image src={`/style-previews/${key}.svg`} width={160} height={90} alt={title} unoptimized className="aspect-video w-full rounded-sm" />
              {selected === key && <Check className="absolute top-1 right-1 size-5 rounded-full bg-accent-terracotta p-1 text-white" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
