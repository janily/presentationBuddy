// Used by next.config.ts for legacy static files, the preview API and srcdoc.
// The deck controller needs inline scripts, but never the studio's origin.
const fontHosts = "https://cdn.jsdelivr.net https://chinese-fonts-cdn.deno.dev";
export const deckResourcePolicy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "script-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  `style-src 'unsafe-inline' https://fonts.googleapis.com https://api.fontshare.com ${fontHosts}`,
  `font-src data: https://fonts.gstatic.com https://cdn.fontshare.com ${fontHosts}`,
].join("; ");

export const deckPreviewHeaders = {
  "Content-Security-Policy": `sandbox allow-scripts; frame-ancestors 'self'; ${deckResourcePolicy}`,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cache-Control": "private, no-store",
};
