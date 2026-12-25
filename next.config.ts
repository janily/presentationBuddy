import type { NextConfig } from "next";
import { deckPreviewHeaders } from "./src/utils/presentation-preview-policy.mjs";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@mastra/*"],
  // Generated documents are runtime data, never server bundle inputs.
  outputFileTracingExcludes: {
    "/api/*": ["./public/generated-slides/**/*", "./generated-slides/**/*", "./public/uploads/**/*"],
  },
  async headers() {
    return [{
      source: "/generated-slides/:path*",
      headers: Object.entries(deckPreviewHeaders).map(([key, value]) => ({ key, value })),
    }];
  },
};

export default nextConfig;
