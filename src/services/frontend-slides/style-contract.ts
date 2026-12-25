import { paletteText } from "./palette-contrast";
import { deckElements } from "./deck-elements";
import type { FrontendSlidesStyleSpec } from "./style-schema";

const STYLE_CONTRACT_MARKER = 'data-presentation-buddy-style-contract="v1"';

function escapeHtmlAttribute(value: string) {
  return value.replace(/[&<>"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  })[character]!);
}

function escapeCssString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildStyleContractStyle(styleSpec: FrontendSlidesStyleSpec) {
  return `<style ${STYLE_CONTRACT_MARKER}>
:root {
  --presentation-style-background: ${styleSpec.palette.background};
  --presentation-stage-text: ${paletteText(styleSpec.palette, "background")};
  --presentation-surface-text: ${paletteText(styleSpec.palette, "surface")};
  --presentation-style-accent: ${styleSpec.palette.accent};
  --presentation-style-display-font: "${escapeCssString(styleSpec.typography.display)}";
  --presentation-style-body-font: "${escapeCssString(styleSpec.typography.body)}";
}
</style>`;
}

function ensureDeckStageStyleIdentity(html: string, styleId: string) {
  const styleIdentity = `data-presentation-style="${escapeHtmlAttribute(styleId)}"`;
  for (const { tag, offset, classes } of deckElements(html)) {
    if (!classes.includes("deck-stage")) continue;

    const existingIdentity = /\sdata-presentation-style(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i;
    const updated = existingIdentity.test(tag)
      ? tag.replace(existingIdentity, ` ${styleIdentity}`)
      : tag.replace(/\s*(\/?)>$/, ` ${styleIdentity}$1>`);
    return html.slice(0, offset) + updated + html.slice(offset + tag.length);
  }
  return html;
}

export function ensureFrontendSlidesStyleContract(
  html: string,
  styleSpec?: FrontendSlidesStyleSpec,
) {
  if (!styleSpec) return html;

  const documentWithIdentity = ensureDeckStageStyleIdentity(html, styleSpec.id);
  const styleContract = buildStyleContractStyle(styleSpec);
  const existingContract = /<style\b[^>]*\bdata-presentation-buddy-style-contract\s*=\s*(["'])v1\1[^>]*>[\s\S]*?<\/style>/i;

  if (existingContract.test(documentWithIdentity)) {
    return documentWithIdentity.replace(existingContract, styleContract);
  }

  const headClose = documentWithIdentity.search(/<\/head\s*>/i);
  if (headClose >= 0) {
    return `${documentWithIdentity.slice(0, headClose)}${styleContract}\n${documentWithIdentity.slice(headClose)}`;
  }

  return `${styleContract}\n${documentWithIdentity}`;
}
