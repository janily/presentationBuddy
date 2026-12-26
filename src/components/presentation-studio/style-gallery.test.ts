import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { listFrontendSlideStyles } from "@/src/services/frontend-slides/style-catalog";
import { StyleGallery } from "./style-gallery";
import { recommendStyles } from "./style-recommendations";
import { recommendationCount } from "./style-browser-data";

const technical = {
  topic: "开发者大会", audience: "TypeScript 工程师", purpose: "conference-talk" as const,
  style: "technical", pageCount: 8,
};
const quarterly = {
  topic: "季度复盘", audience: "管理团队", purpose: "internal-presentation" as const,
  style: "professional", pageCount: 4,
};

const allIds = listFrontendSlideStyles().map(style => style.id).sort();
const props = { onPick: () => {}, disabled: false };

describe("style gallery", () => {
  it("offers the full library on the homepage and can open on the last selection", () => {
    const markup = renderToStaticMarkup(createElement(StyleGallery, { ...props, selected: "bold-template-pink-script" }));
    expect(markup).toContain("全部风格");
    expect(markup).toMatch(/type="range"[^>]*aria-label="横向滚动风格缩略图"/);
    expect(markup).toContain("Pink Script — After Hours 封面示例");
    expect(markup).toContain("已选用");
    expect(markup.match(/aria-label="预览 /g)).toHaveLength(47);
    for (const id of allIds) expect(markup).toContain(`/style-previews/${id}.svg`);
  });

  it("keeps the complete set available when the brief or the recommendations change", () => {
    const previews = recommendStyles(technical);
    expect(previews[0].style.id).toBe("terminal-green");
    expect(recommendStyles(quarterly)[0].style.id).toBe("notebook-tabs");

    let ranked = previews;
    for (let i = 0; i <= Math.ceil(allIds.length / recommendationCount); i++) {
      const oldPicks = ranked.slice(0, recommendationCount).map(item => item.style.id);
      ranked = recommendStyles(technical, oldPicks[0]);
      expect(ranked.map(item => item.style.id).sort()).toEqual(allIds);
      expect(ranked.slice(0, recommendationCount).some(item => oldPicks.includes(item.style.id))).toBe(false);
    }
  });

  it.each([false, true])("renders all cards and preserves a choice outside the recommendations when revising = %s", revising => {
    const discovery = {
      previews: recommendStyles(quarterly),
      confirm: () => {},
      dismiss: revising ? () => {} : undefined,
    };
    const markup = renderToStaticMarkup(createElement(StyleGallery, { ...props, discovery, selected: "bold-template-retro-windows" }));
    expect(markup.match(/aria-label="放大预览 /g)).toHaveLength(47);
    expect(markup.match(/>推荐</g)).toHaveLength(recommendationCount);
    expect(markup).toContain("复古视窗");
    expect(markup).toMatch(/<footer[^]*复古视窗/);
    expect(markup).toContain(revising ? "应用到当前文稿" : "生成大纲");
    expect(markup.includes("返回文稿")).toBe(revising);
    expect(markup).not.toContain("换一批");
  });
});
