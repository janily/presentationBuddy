import { expect, it } from "vitest";
import { applyPaletteRevision } from "./palette-revision";
import { listFrontendSlideStyles } from "./style-catalog";
import { frontendSlidesStyleSpecSchema } from "./style-schema";

const styles = listFrontendSlideStyles();
const style = styles[0];

it("accepts every selectable style and its palette revisions", () => {
  for (const item of styles) {
    expect(frontendSlidesStyleSpecSchema.safeParse(item).success).toBe(true);
    expect(frontendSlidesStyleSpecSchema.safeParse(applyPaletteRevision(item, "改成深蓝色")).success).toBe(true);
  }
});

it.each(["red", "#abc", "#1234", "#789ABC", "#DDEE7788", "rgb(12 45 67 / 80%)", "hsl(128deg, 42%, 28%)"])(
  "allows literal palette color %s", (accent) => {
    expect(frontendSlidesStyleSpecSchema.safeParse({ ...style, palette: { ...style.palette, accent } }).success).toBe(true);
  },
);

it.each(["red; display:none", "</style>", "url(external)", "red}"])("rejects nonliteral styles %s", (value) => {
  expect(frontendSlidesStyleSpecSchema.safeParse({ ...style, palette: { ...style.palette, background: value } }).success).toBe(false);
});

it("rejects markup in a font name", () => {
  const typography = { ...style.typography, display: "My font</style>" };
  expect(frontendSlidesStyleSpecSchema.safeParse({ ...style, typography }).success).toBe(false);
});
