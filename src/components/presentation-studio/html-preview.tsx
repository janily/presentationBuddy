"use client";

import { Download, Maximize } from "lucide-react";
import { memo, useMemo, useRef, useState } from "react";
import { deckResourcePolicy } from "@/src/utils/presentation-preview-policy.mjs";

function downloadHtml(html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "presentation.html";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give browsers time to start the download before releasing its blob.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

function previewDocument(html: string) {
  // A srcdoc frame has no HTTP response headers. Apply resource restrictions
  // before any generated markup; the sandbox itself belongs on the iframe.
  const content = html.replace(/^\s*<!doctype\s+html\s*>/i, "");
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${deckResourcePolicy}"><meta name="referrer" content="no-referrer">${content}`;
}

function HtmlPreview({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => previewDocument(html), [html]);
  const [error, setError] = useState("");

  async function present() {
    const deck = frame.current;
    if (!deck) return;
    try {
      setError("");
      await deck.requestFullscreen();
      deck.focus();
    } catch {
      setError("无法全屏，请下载 HTML 后在浏览器中打开。");
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-b border-[var(--border-light)] bg-[var(--bg-card)] px-3 py-2 sm:px-4 sm:py-3">
        {error && <p role="status" className="mr-auto text-xs text-[var(--error)]">{error}</p>}
        <button type="button" onClick={present} className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium hover:bg-[var(--bg-secondary)]">
          <Maximize aria-hidden="true" className="h-4 w-4" />全屏演示
        </button>
        <button type="button" onClick={() => downloadHtml(html)} className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-terracotta-dark)] px-4 text-sm font-medium text-white hover:bg-[var(--accent-terracotta)]">
          <Download aria-hidden="true" className="h-4 w-4" />下载 HTML
        </button>
      </div>
      <iframe
        ref={frame}
        title="演示文稿预览"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        className="min-h-0 w-full flex-1 border-0"
      />
    </div>
  );
}

export default memo(HtmlPreview);
