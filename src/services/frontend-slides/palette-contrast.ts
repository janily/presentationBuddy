import type { FrontendSlidesStyleSpec } from "./style-schema";

type Palette = FrontendSlidesStyleSpec["palette"];

// WCAG relative luminance for the opaque sRGB hex colors used by the catalog.
// Custom CSS colors may depend on browser state, so leave them to the renderer.
function luminance(color: string) {
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) return null;
  const hex = color.length === 4 ? color.slice(1).replace(/./g, "$&$&") : color.slice(1);
  const [r, g, b] = [0, 2, 4].map(offset => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(background: string, text: string) {
  const a = luminance(background);
  const b = luminance(text);
  return a === null || b === null ? null : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function paletteText(palette: Palette, layer: "background" | "surface") {
  const base = palette[layer];
  const original = contrastRatio(base, palette.text);
  if (original === null || original >= 4.5) return palette.text;
  const alternate = layer === "surface" ? palette.background : palette.surface;
  return [alternate, palette.secondary, palette.accent, "#ffffff", "#000000"]
    .find(candidate => (contrastRatio(base, candidate) ?? 0) >= 4.5) ?? palette.text;
}
