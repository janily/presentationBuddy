import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listFrontendSlideStyles } from "@/src/services/frontend-slides/style-catalog";
import { filterStyles, styleCards, styleCategories, styleTones } from "./style-browser-data";

describe("style browser", () => {
  it("exposes every catalog style exactly once with its original name and SVG", () => {
    const catalog = new Map(listFrontendSlideStyles().map(style => [style.id, style.name]));
    expect(styleCards).toHaveLength(47);
    expect(styleCards).toHaveLength(catalog.size);
    expect(new Map(styleCards.map(card => [card.id, card.name]))).toEqual(catalog);
    for (const card of styleCards) {
      expect(existsSync(path.join(process.cwd(), "public", "style-previews", card.id + ".svg")), card.id).toBe(true);
      expect(card.label).toMatch(/\p{Script=Han}/u);
      expect(card.categories.length).toBeGreaterThan(0);
      expect(styleTones).toContain(card.tone);
      for (const category of card.categories) expect(styleCategories).toContain(category);
    }
  });

  it("keeps the original six examples at the start of the gallery", () => {
    expect(styleCards.slice(0, 6).map(card => card.id)).toEqual([
      "vintage-editorial", "dark-botanical", "electric-studio",
      "notebook-tabs", "split-pastel", "swiss-modern",
    ]);
  });

  it("combines category, tone and keyword filters while preserving input order", () => {
    const cards = [...styleCards].reverse();
    const filters = { category: "科技", tone: "深色", query: "" };
    expect(filterStyles(cards, { category: "", tone: "", query: "  " })).toEqual(cards);
    expect(filterStyles(cards, filters)).toEqual(
      cards.filter(card => card.categories.includes("科技") && card.tone === "深色"),
    );
    expect(filterStyles(cards, { ...filters, query: "代码" }).map(card => card.id)).toEqual(["terminal-green"]);
    expect(filterStyles(cards, { ...filters, query: "代码", tone: "浅色" })).toEqual([]);
    expect(filterStyles(cards, { ...filters, query: "代码", category: "商务" })).toEqual([]);
  });

  it.each([
    ["  Ｐａｐｅｒ & INK  ", "paper-ink"],
    ["暗色植物", "dark-botanical"],
    ["工程 技术", "circuit-blueprint"],
    ["Pink script — AFter hours", "bold-template-pink-script"],
  ])("finds %s by name, label or keywords", (query, id) => {
    expect(filterStyles(styleCards, { category: "", tone: "", query }).map(card => card.id)).toEqual([id]);
  });
});
