import { expect, it } from "vitest";
import { contrastRatio, paletteText } from "./palette-contrast";
import { getFrontendSlideStyle, listFrontendSlideStyles } from "./style-catalog";
import { ensureFrontendSlidesStyleContract } from "./style-contract";

it("provides accessible text on both layers of every catalog style", () => {
  expect(contrastRatio("#fff", "#000")).toBe(21);
  for (const { palette, name } of listFrontendSlideStyles()) {
    for (const layer of ["background", "surface"] as const) {
      const color = paletteText(palette, layer);
      expect(contrastRatio(palette[layer], color), name + " " + layer).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it("separates dark-stage text from light-paper text and preserves custom CSS colors", () => {
  const style = getFrontendSlideStyle("notebook-tabs")!;
  const html = ensureFrontendSlidesStyleContract("<html><head></head></html>", style);
  expect(html).toContain("--presentation-stage-text: #f8f6f1;");
  expect(html).toContain("--presentation-surface-text: #1a1a1a;");
  expect(paletteText({ ...style.palette, text: "CanvasText" }, "background")).toBe("CanvasText");
});
