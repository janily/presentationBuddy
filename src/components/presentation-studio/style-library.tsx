import Image from "next/image";
import { useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Heart, LayoutGrid, Search, Sparkles, X, ZoomIn } from "lucide-react";
import { filterStyles, styleCategories, styleTones, type StyleCard } from "./style-browser-data";
import type { useStyleFavorites } from "./style-favorites";

type Favorites = ReturnType<typeof useStyleFavorites>;

export function FavoriteButton({ card, saved }: { card: StyleCard; saved: Favorites }) {
  const active = saved.favorites.has(card.id);
  const label = active ? "取消收藏" : "收藏";
  return (
    <button type="button" aria-label={`${label}${card.label}`} title={label} aria-pressed={active}
      className="grid size-9 shrink-0 place-items-center rounded-lg text-text-secondary hover:bg-black/5 hover:text-accent-terracotta aria-pressed:text-accent-terracotta"
      onClick={() => saved.toggle(card.id)}>
      <Heart className="size-[17px]" fill={active ? "currentColor" : "none"} />
    </button>
  );
}

type LibraryProps = {
  cards: StyleCard[];
  saved: Favorites;
  selected?: string;
  disabled: boolean;
  recommended: number;
  onPreview: (card: StyleCard) => void;
  onPick: (card: StyleCard) => void;
  onReturn?: () => void;
};

const all = { category: "", tone: "", query: "", favorites: false };

export function StyleLibrary({ cards, saved, selected, disabled, recommended, onPreview, onPick, onReturn }: LibraryProps) {
  const [filters, setFilters] = useState(all);
  const list = useRef<HTMLDivElement>(null);
  const filtered = filterStyles(cards, filters).filter(card => !filters.favorites || saved.favorites.has(card.id));
  const count = filtered.length === cards.length ? String(cards.length) : `${filtered.length} / ${cards.length}`;
  const topPicks = cards.slice(0, recommended || 6);

  function update(changes: Partial<typeof all>) {
    setFilters(current => ({ ...current, ...changes }));
    if (list.current) list.current.scrollTop = 0;
  }

  return (
    <>
      <div className="shrink-0 border-b border-border-light bg-bg-card px-4 pt-4 pb-3 @2xl:px-7 @2xl:pt-6 @2xl:pb-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h2 className="mr-auto flex items-center gap-2 text-lg font-semibold">
            <LayoutGrid className="size-[19px] text-accent-terracotta" />风格库
            <span className="text-sm font-normal text-text-secondary tabular-nums" aria-live="polite">{count}</span>
          </h2>
          <label className="order-last flex h-9 w-full items-center gap-2 rounded-lg border border-border-medium bg-white px-3 text-sm focus-within:border-accent-terracotta @xl:order-none @xl:w-48">
            <Search className="size-4 shrink-0 text-text-muted" />
            <input type="search" aria-label="搜索风格" value={filters.query} onChange={e => update({ query: e.target.value })}
              placeholder="搜索风格或关键词" className="min-w-0 flex-1 text-base outline-none placeholder:text-text-muted focus-visible:outline-none @xl:text-sm" />
          </label>
          {onReturn && (
            <button type="button" onClick={onReturn} className="inline-flex min-h-9 items-center gap-1.5 text-sm text-text-secondary hover:text-accent-terracotta">
              <ArrowLeft className="size-4" />{recommended ? "返回文稿" : "返回预览"}
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-text-secondary @2xl:mt-5">
          <div role="group" aria-label="风格分类" className="flex w-full min-w-0 gap-1 overflow-x-auto @2xl:mr-auto @2xl:w-auto">
            {["", ...styleCategories].map(category => (
              <button type="button" key={category} aria-pressed={category === filters.category} onClick={() => update({ category })}
                className="min-h-9 shrink-0 grow rounded-lg px-1 whitespace-nowrap @sm:px-2 hover:bg-bg-secondary aria-pressed:bg-text-primary aria-pressed:font-medium aria-pressed:text-white @3xl:px-3">
                {category || "全部"}
              </button>
            ))}
          </div>
          <button type="button" aria-pressed={filters.favorites} onClick={() => update({ favorites: !filters.favorites })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-medium bg-white px-3 hover:text-accent-terracotta aria-pressed:border-accent-terracotta aria-pressed:text-accent-terracotta">
            <Heart className="size-3.5" fill={filters.favorites ? "currentColor" : "none"} />收藏
          </button>
          <label className="relative">
            <select aria-label="明暗筛选" value={filters.tone} onChange={e => update({ tone: e.target.value })}
              className="h-9 cursor-pointer appearance-none rounded-lg border border-border-medium bg-white pr-8 pl-3 hover:text-accent-terracotta">
              <option value="">全部色调</option>
              {styleTones.map(tone => <option key={tone}>{tone}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2" />
          </label>
          {(filters.query || filters.category || filters.tone || filters.favorites) && (
            <button type="button" onClick={() => update(all)} className="inline-flex min-h-9 items-center gap-1 px-1 hover:text-accent-terracotta" aria-label="清空筛选">
              <X className="size-4" />重置
            </button>
          )}
        </div>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 @2xl:p-7">
        {filtered.length === 0 ? (
          <div role="status" className="grid h-full place-content-center justify-items-center gap-3 text-sm text-text-secondary">
            {filters.favorites && saved.favorites.size === 0 ? "还没有收藏，点击风格旁的爱心即可收藏" : "没有找到匹配的风格"}
            <button type="button" className="rounded-lg border border-border-medium bg-white px-4 py-2 text-text-primary hover:text-accent-terracotta" onClick={() => update(all)}>查看全部风格</button>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 @xl:gap-x-5 @3xl:grid-cols-3 @5xl:grid-cols-4">
            {filtered.map(card => {
              const active = selected === card.id;
              return (
                <li key={card.id} className="group min-w-0">
                  <button type="button" aria-label={`放大预览 ${card.name}`} onClick={() => onPreview(card)}
                    className={`relative block aspect-video w-full overflow-hidden rounded-lg bg-white shadow-sm ring-1 transition hover:shadow-md ${active ? "ring-2 ring-accent-terracotta ring-offset-2 ring-offset-bg-primary" : "ring-border-light"}`}>
                    <Image src={`/style-previews/${card.id}.svg`} alt={card.name} width={960} height={540} unoptimized className="aspect-video w-full" />
                    <span className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-md bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <ZoomIn className="size-4" />
                    </span>
                  </button>
                  <div className="mt-2 flex flex-wrap items-center gap-y-0.5">
                    <div className="mr-auto min-w-0 grow basis-full pr-1 @xl:basis-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold">{card.label}</h3>
                        {topPicks.includes(card) && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-accent-terracotta">
                            <Sparkles className="size-3" />{recommended ? "推荐" : "精选"}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-text-secondary" title={card.name}>{card.name}</p>
                    </div>
                    <FavoriteButton card={card} saved={saved} />
                    <button type="button" aria-label={`${active ? "已选" : "选用"}${card.label}风格预览`} aria-pressed={active}
                      disabled={disabled || active} onClick={() => onPick(card)}
                      className="ml-auto inline-flex h-9 items-center justify-center gap-0.5 rounded-lg border border-border-medium bg-white px-2.5 text-sm hover:border-accent-terracotta hover:text-accent-terracotta aria-pressed:border-accent-terracotta aria-pressed:bg-accent-terracotta aria-pressed:text-white">
                      {active ? <><Check className="size-3.5" />已选</> : "选用"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
