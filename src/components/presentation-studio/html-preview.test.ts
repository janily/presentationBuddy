import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import HtmlPreview from "./html-preview";

it("runs inline controls in an opaque frame with restrictions before any generated markup", () => {
  const deck = '<!DOCTYPE html><html lang="zh"><head><script>startDeck()</script></head></html>';
  const markup = renderToStaticMarkup(createElement(HtmlPreview, { html: deck }));
  expect(markup).toContain('sandbox="allow-scripts"');
  expect(markup).toContain('referrerPolicy="no-referrer"');
  expect(markup).not.toContain("allow-same-origin");
  expect(markup).toContain("Content-Security-Policy");
  expect(markup.indexOf("Content-Security-Policy")).toBeLessThan(markup.indexOf("startDeck()"));
  expect(markup).toContain("下载 HTML");
  expect(markup).toContain("全屏演示");
});
