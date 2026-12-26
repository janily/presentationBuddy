import { deckElements } from "./deck-elements";
import type { FrontendSlidesStyleSpec } from "./style-schema";

// Only these controlled diagnostics may be included in a regeneration prompt.
export class FrontendSlidesValidationError extends Error {}

export function stripHtmlCodeFence(html: string) {
  return html
    .trim()
    .replace(/^```(?:html)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
}

export function extractHtmlFromAgentResult(result: string) {
  const content = result.trim();
  if (!content) {
    throw new FrontendSlidesValidationError("frontend-slides agent returned empty output (stream may have been aborted or truncated)");
  }

  const fencedMatch = content.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }

  const htmlMatch = content.match(/(?:<!doctype html>|<html[\s>])[\s\S]*<\/html>/i);
  if (htmlMatch?.[0]) {
    return htmlMatch[0].trim();
  }

  throw new FrontendSlidesValidationError("Failed to extract HTML from frontend-slides agent result");
}

function inspectDeck(html: string) {
  let sections = 0;
  let slides = 0;
  let viewport = false;
  let stage: string | undefined;
  for (const { name, classes, tag } of deckElements(html)) {
    if (name === "section") sections++;
    if (classes.includes("slide")) slides++;
    if (classes.includes("deck-viewport")) viewport = true;
    if (classes.includes("deck-stage")) stage ??= tag;
  }
  return { count: slides || sections, slides, viewport, stage };
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getStyleSheets(html: string) {
  const styleBlocks = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1])
    .join("\n");
  const inlineStyles = [...html.matchAll(/\sstyle\s*=\s*(["'])(.*?)\1/gi)]
    .map((match) => `${match[2]};`)
    .join("\n");
  const presentationAttributes = [...html.matchAll(/\b(fill|stroke|stop-color|color|font-family)\s*=\s*(["'])(.*?)\2/gi)]
    .map((match) => `${match[1]}: ${match[3]};`)
    .join("\n");

  return [styleBlocks, inlineStyles, presentationAttributes]
    .filter(Boolean)
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
}

function cssDeclaresToken(css: string, property: string, value: string) {
  const quotedValue = value.startsWith("#")
    ? escapeRegExp(value)
    : `["']?${escapeRegExp(value)}["']?`;
  return new RegExp(
    `${escapeRegExp(property)}\\s*:\\s*${quotedValue}(?=\\s*(?:!important\\s*)?(?:;|}|$))`,
    "im",
  ).test(css);
}

// Index each declaration once. Starting at normal CSS properties, walk only
// aliases that can feed a rendered style. A Set terminates cycles and avoids
// enumerating every possible path through shared custom properties.
function getRenderedStyleValues(css: string) {
  const variables = new Map<string, string[]>();
  const referenced = new Set<string>();
  const values: string[] = [];
  const visit = (value: string) => {
    values.push(value);
    for (const ref of value.matchAll(/var\(\s*(--[-\w]+)\s*[,)]/gi)) {
      referenced.add(ref[1]);
    }
  };

  for (const [, property, value] of css.matchAll(/(?:^|[;{])\s*([-\w]+)\s*:\s*([^;{}]*)(?=[;}])/gm)) {
    if (!property.startsWith("--")) {
      visit(value);
    } else {
      const definitions = variables.get(property);
      if (definitions) definitions.push(value);
      else variables.set(property, [value]);
    }
  }

  // Set iteration includes references discovered along the way.
  for (const property of referenced) {
    variables.get(property)?.forEach(visit);
  }
  return values;
}

function cssTokenPattern(token: string) {
  const normalizedToken = token.trim();
  const hexMatch = normalizedToken.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);

  if (hexMatch) {
    const [, redHex, greenHex, blueHex] = hexMatch;
    const [red, green, blue] = [redHex, greenHex, blueHex].map((channel) => Number.parseInt(channel, 16));
    const hexPattern = `${escapeRegExp(normalizedToken)}(?:[0-9a-f]{2})?(?![0-9a-f])`;
    const rgbPattern = `rgba?\\(\\s*${red}\\s*(?:,\\s*|\\s+)${green}\\s*(?:,\\s*|\\s+)${blue}(?:\\s*(?:,|/)\\s*[\\d.]+%?)?\\s*\\)`;
    return new RegExp(`(?:${hexPattern}|${rgbPattern})`, "i");
  }

  const escapedToken = escapeRegExp(normalizedToken);
  return new RegExp(`(?:^|[^a-z0-9_-])["']?${escapedToken}["']?(?![a-z0-9_-])`, "i");
}

function getMissingStyleGrammar(css: string, styleSpec: FrontendSlidesStyleSpec) {
  if (styleSpec.id !== "bold-template-neo-grid-bold") return [];

  const rules = [
    {
      passed: /grid-template-columns\s*:\s*repeat\(\s*12\s*,\s*1fr\s*\)/i.test(css),
      label: "12-column grid",
    },
    {
      passed: /grid-template-rows\s*:\s*repeat\(\s*8\s*,\s*1fr\s*\)/i.test(css),
      label: "8-row grid",
    },
    {
      passed: /(?:^|[;{])\s*(?:gap|grid-gap)\s*:\s*12px\b/im.test(css),
      label: "12px grid gap",
    },
  ];

  return rules.filter((rule) => !rule.passed).map((rule) => rule.label);
}

export function countGeneratedSlides(html: string) {
  return inspectDeck(html).count;
}

export function assertFrontendSlidesComplete(html: string, expectedSlideCount: number) {
  assertSlideCount(countGeneratedSlides(html), expectedSlideCount);
}

function assertSlideCount(slideCount: number, expectedSlideCount: number) {
  if (slideCount !== expectedSlideCount) {
    throw new FrontendSlidesValidationError(`frontend-slides output contains ${slideCount} slide(s), expected exactly ${expectedSlideCount}`);
  }
}

export function assertFrontendSlidesDocument(
  html: string,
  expectedSlideCount: number,
  styleSpec?: FrontendSlidesStyleSpec,
) {
  const deck = inspectDeck(html);
  assertSlideCount(deck.count, expectedSlideCount);

  const checks = [
    {
      passed: /(?:<!doctype html>|<html[\s>])[\s\S]*<\/html>\s*$/i.test(html.trim()),
      message: "document is truncated or missing a closing html tag",
    },
    {
      passed: deck.viewport && deck.stage,
      message: "missing frontend-slides viewport or stage elements",
    },
    {
      passed: deck.slides > 0,
      message: "missing frontend-slides .slide elements",
    },
    {
      passed: /visibility\s*:\s*hidden/i.test(html)
        && /visibility\s*:\s*visible/i.test(html)
        && /pointer-events\s*:\s*none/i.test(html)
        && /pointer-events\s*:\s*auto/i.test(html),
      message: "missing viewport-base visibility and pointer-events rules",
    },
    {
      passed: !/\.slide\s*\{[^}]*display\s*:\s*none/gi.test(html)
        && !/\.slide\.active\s*\{[^}]*display\s*:\s*block/gi.test(html),
      message: "uses display none/block for slide switching instead of viewport-base visibility rules",
    },
    {
      passed: /prefers-reduced-motion\s*:\s*reduce/i.test(html),
      message: "missing prefers-reduced-motion support",
    },
    {
      passed: /addEventListener\s*\(\s*["']keydown["']/i.test(html),
      message: "missing keyboard navigation",
    },
    {
      passed: !/<script\b[^>]*\bsrc\s*=/i.test(html),
      message: "uses an external script instead of a zero-dependency inline controller",
    },
  ];

  const failed = checks.find((check) => !check.passed);
  if (failed) {
    throw new FrontendSlidesValidationError(`frontend-slides output failed validation: ${failed.message}`);
  }

  if (styleSpec) {
    const css = getStyleSheets(html);
    const requiredProperties = [
      ["--presentation-style-background", styleSpec.palette.background],
      ["--presentation-style-accent", styleSpec.palette.accent],
      ["--presentation-style-display-font", styleSpec.typography.display],
      ["--presentation-style-body-font", styleSpec.typography.body],
    ] as const;
    const renderedValues = getRenderedStyleValues(css);
    const missingProperties = requiredProperties
      .filter(([property, value]) => {
        if (!cssDeclaresToken(css, property, value)) return true;
        const pattern = cssTokenPattern(value);
        return !renderedValues.some((rendered) => pattern.test(rendered));
      })
      .map(([property]) => property);
    const missingStyleGrammar = getMissingStyleGrammar(css, styleSpec);
    const hasStyleIdentity = deck.stage?.match(/\sdata-presentation-style\s*=\s*(["'])(.*?)\1/i)?.[2] === styleSpec.id;

    if (!hasStyleIdentity || missingProperties.length > 0 || missingStyleGrammar.length > 0) {
      throw new FrontendSlidesValidationError(
        `frontend-slides output failed selected style contract: ${[
          !hasStyleIdentity ? `missing deck style identity ${styleSpec.id}` : "",
          missingProperties.length > 0 ? `missing or unused ${missingProperties.join(", ")}` : "",
          missingStyleGrammar.length > 0 ? `missing visual grammar ${missingStyleGrammar.join(", ")}` : "",
        ].filter(Boolean).join("; ")}`,
      );
    }
  }
}
