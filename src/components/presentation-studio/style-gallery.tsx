"use client";

import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, LayoutGrid, LayoutTemplate } from "lucide-react";
import type { FrontendSlidesStylePreview, FrontendSlidesStyleSpec } from "@/src/services/frontend-slides/style-schema";
import { recommendationCount, styleCards, type StyleCard } from "./style-browser-data";
import { FavoriteButton, StyleLibrary } from "./style-library";
import { useStyleFavorites } from "./style-favorites";
import styles from "./style-gallery.module.css";

type GalleryProps = {
  selected?: string;
  onPick: (style: FrontendSlidesStyleSpec | null) => void;
  disabled: boolean;
  discovery?: {
    previews: FrontendSlidesStylePreview[];
    confirm: () => void;
    dismiss?: () => void;
  };
};

const cardById = new Map(styleCards.map(card => [card.id, card]));
const primary = "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent-terracotta px-4 text-sm font-semibold text-white hover:bg-accent-terracotta-light disabled:opacity-50";

function ThumbnailScrollbar({ strip }: { strip: RefObject<HTMLDivElement | null> }) {
  const slider = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const row = strip.current;
    const rail = slider.current;
    if (!row || !rail) return;

    // The strip is the source of truth for touch, wheel and preview navigation.
    // Update only the range control, without re-rendering the covers on scroll.
    const sync = () => {
      rail.valueAsNumber = row.scrollLeft;
      rail.setAttribute("aria-valuetext", `${Math.round(100 * rail.valueAsNumber / (Number(rail.max) || 1))}%`);
    };

    const measure = () => {
      const { clientWidth, scrollWidth } = row;
      if (!clientWidth) return;
      rail.max = String(scrollWidth - clientWidth);
      rail.disabled = scrollWidth <= clientWidth;
      const width = rail.clientWidth * clientWidth / scrollWidth;
      rail.style.setProperty("--thumb-width", `${Math.max(36, width)}px`);
      sync();
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    row.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", sync);
    };
  }, [strip]);

  return (
    <input ref={slider} type="range" min={0} defaultValue={0} aria-label="横向滚动风格缩略图"
      className={styles.rail}
      onInput={event => strip.current?.scrollTo({ left: event.currentTarget.valueAsNumber })}
      onKeyDown={event => {
        const row = strip.current;
        if (!row || row.children.length < 2 || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const forward = event.key === "ArrowRight" || event.key === "ArrowUp";
        const step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left;
        row.scrollBy({ left: forward ? step : -step });
      }}
    />
  );
}

export function StyleGallery({ selected, onPick, disabled, discovery }: GalleryProps) {
  const previews = discovery?.previews;
  const cards = useMemo(() => previews
    ? previews.map(({ style }) => cardById.get(style.id)!)
    : styleCards, [previews]);
  const [mode, setMode] = useState<"home" | "library" | "detail">(discovery ? "library" : "home");
  const [index, setIndex] = useState(() => Math.max(0, cards.findIndex(card => card.id === selected)));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = cards[index];
  const selectedCard = selected ? cardById.get(selected) : undefined;
  const active = current.id === selected;
  const busy = disabled || loading;
  const saved = useStyleFavorites();
  const requestId = useRef(0);
  const strip = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const libraryButton = useRef<HTMLButtonElement>(null);
  const library = useRef<HTMLDivElement>(null);
  const lastOrigin = useRef<HTMLElement | null>(null);
  const move = (delta: number) => setIndex(i => (i + delta + cards.length) % cards.length);
  const action = discovery?.dismiss ? "应用到当前文稿" : "生成大纲";

  useEffect(() => () => { requestId.current++; }, []);

  useLayoutEffect(() => {
    const row = strip.current;
    const thumb = row?.children[index] as HTMLElement | undefined;
    if (!row || !thumb) return;
    if (row.contains(document.activeElement)) thumb.focus({ preventScroll: true });
    const left = thumb.offsetLeft - 4;
    const right = thumb.offsetLeft + thumb.offsetWidth + 4;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [index, mode]);

  function preview(card: StyleCard) {
    lastOrigin.current = document.activeElement as HTMLElement;
    setIndex(cards.indexOf(card));
    setMode("detail");
    requestAnimationFrame(() => libraryButton.current?.focus({ preventScroll: true }));
  }

  function showLibrary() {
    setMode("library");
    requestAnimationFrame(() => {
      const origin = lastOrigin.current;
      const target = origin?.isConnected && !origin.matches(":disabled") ? origin : library.current;
      target?.focus({ preventScroll: true });
    });
  }

  function returnHome() {
    lastOrigin.current = null;
    setMode("home");
    requestAnimationFrame(() => libraryButton.current?.focus({ preventScroll: true }));
  }

  async function pick(card: StyleCard) {
    if (busy) return;
    setFailed(false);
    if (discovery) {
      const preview = discovery.previews.find(item => item.style.id === card.id);
      if (preview) onPick(preview.style);
      return;
    }
    if (selected === card.id) return onPick(null);
    const request = ++requestId.current;
    setLoading(true);
    try {
      const { getFrontendSlideStyle } = await import("@/src/services/frontend-slides/style-catalog");
      if (requestId.current !== request) return;
      const style = getFrontendSlideStyle(card.id);
      if (!style) throw new Error("Unknown style");
      onPick(style);
      if (mode === "library") preview(card);
    } catch {
      if (requestId.current === request) setFailed(true);
    } finally {
      if (requestId.current === request) setLoading(false);
    }
  }

  return (
    <section aria-label="演示风格" className="@container flex h-full min-h-0 flex-col"
      onKeyDown={event => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
        if (event.key === "Escape") {
          if (mode === "detail") showLibrary();
          else if (mode === "library") {
            if (!discovery) returnHome();
            else if (!busy) discovery.dismiss?.();
          }
        } else if (mode !== "library" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      {failed && <p role="alert" className="py-2 text-center text-sm text-error">未能加载风格，请重试。</p>}
      {mode !== "home" && (
        <div ref={library} tabIndex={-1} className={mode === "library" ? "flex min-h-0 flex-1 flex-col focus-visible:outline-none" : "hidden"}>
          <StyleLibrary cards={cards} selected={selected} saved={saved} disabled={busy}
            recommended={discovery ? recommendationCount : 0}
            onPreview={preview} onPick={pick}
            onReturn={discovery ? discovery.dismiss : returnHome} />
          {discovery && (
            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border-light bg-white px-4 py-3 @2xl:px-7">
              <div className="min-w-0 text-sm text-text-secondary" role="status">
                {selectedCard ? (
                  <button type="button" className="flex max-w-full items-center gap-2 hover:text-accent-terracotta" onClick={() => preview(selectedCard)}>
                    <Image alt="" src={`/style-previews/${selectedCard.id}.svg`} width={64} height={36} unoptimized className="hidden rounded ring-1 ring-border-light @md:block" />
                    <span className="truncate">已选 <strong className="font-semibold text-text-primary">{selectedCard.label}</strong></span>
                  </button>
                ) : "点击封面可放大预览"}
              </div>
              <button type="button" onClick={discovery.confirm} disabled={busy || !selectedCard} className={primary}>{action}</button>
            </footer>
          )}
        </div>
      )}
      {mode !== "library" && (
        <div className="studio-gallery min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full flex-col justify-center px-4 pt-4 pb-1 @xl:px-[5%] @xl:pt-6 @xl:pb-2">
            <div className="mx-auto w-full max-w-[clamp(34rem,calc((100dvh-286px)*1.6),1080px)]">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-semibold"><LayoutTemplate className="size-[18px] text-accent-terracotta" />风格预览</h2>
                <div className="flex items-center gap-2 @md:gap-3">
                  <span className="text-sm tabular-nums text-text-secondary">{String(index + 1).padStart(2, "0")} &nbsp;/&nbsp; {cards.length}</span>
                  <button type="button" aria-label="上一种风格" onClick={() => move(-1)} className="gallery-arrow"><ArrowLeft className="size-4" /></button>
                  <button type="button" aria-label="下一种风格" onClick={() => move(1)} className="gallery-arrow"><ArrowRight className="size-4" /></button>
                </div>
              </div>
              <Image src={`/style-previews/${current.id}.svg`} width={960} height={540} unoptimized loading="eager" alt={`${current.name} 封面示例`}
                draggable={false} className="aspect-video w-full touch-pan-y rounded-lg shadow-[0_10px_30px_#39261412,0_1px_4px_#39261412]"
                onTouchStart={e => { swipe.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
                onTouchEnd={e => {
                  if (!swipe.current) return;
                  const dx = e.changedTouches[0].clientX - swipe.current.x;
                  const dy = e.changedTouches[0].clientY - swipe.current.y;
                  if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.5)) move(dx < 0 ? 1 : -1);
                  swipe.current = null;
                }} />
              <div className="my-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 @xl:my-4">
                <div className="flex w-full min-w-0 items-center justify-between gap-2 @2xl:w-auto @2xl:flex-1 @2xl:justify-start">
                  <h3 className="min-w-0" aria-live="polite">
                    <span className="flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
                      {current.name}<span className="text-sm font-normal text-text-secondary">{current.label}</span>
                    </span>
                    {previews && (
                      <span className="mt-1 flex items-center gap-1 text-xs font-normal text-text-secondary">
                        {Object.entries(previews[index].style.palette).map(([key, color]) => (
                          <span key={key} className="size-3 rounded-full border border-border-light" style={{ backgroundColor: color }} title={color} />
                        ))}
                        <span className="ml-1 truncate">{previews[index].style.typography.display}</span>
                      </span>
                    )}
                  </h3>
                  <FavoriteButton card={current} saved={saved} />
                </div>
                <div className="flex w-full items-center justify-between gap-2 @2xl:w-auto">
                  <button type="button" ref={libraryButton} onClick={showLibrary}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-medium bg-white px-3 text-sm font-medium hover:border-accent-terracotta hover:text-accent-terracotta">
                    <LayoutGrid className="size-4" />全部风格 <span className="text-text-secondary tabular-nums">{cards.length}</span>
                  </button>
                  {discovery && active ? (
                    <button type="button" disabled={busy} className={primary} onClick={discovery.confirm}>{action}</button>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => pick(current)} aria-pressed={active} className={primary}>
                      {active ? <><Check className="size-4" />已选用 · 取消</> : "选用此风格"}
                    </button>
                  )}
                </div>
              </div>
              <div ref={strip} role="group" aria-label="风格缩略图"
                className={`${styles.strip} relative -mx-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain p-1`}>
                {cards.map((card, i) => (
                  <button type="button" key={card.id} aria-label={`预览 ${card.name}`} aria-pressed={index === i} tabIndex={index === i ? 0 : -1} onClick={() => setIndex(i)}
                    className="relative w-[calc((100%-1.5rem)/3)] shrink-0 snap-start rounded-sm shadow-sm ring-accent-terracotta ring-offset-2 ring-offset-[#f0ede7] hover:ring-1 aria-pressed:ring-2 @md:w-[calc((100%-2.25rem)/4)] @2xl:w-[calc((100%-3.75rem)/6)]">
                    <Image src={`/style-previews/${card.id}.svg`} width={160} height={90} alt="" unoptimized className="aspect-video w-full rounded-sm" />
                    {selected === card.id && <Check className="absolute top-1 right-1 size-5 rounded-full bg-accent-terracotta p-1 text-white" />}
                  </button>
                ))}
              </div>
              <ThumbnailScrollbar strip={strip} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
