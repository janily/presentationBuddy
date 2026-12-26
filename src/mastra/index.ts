import { Mastra } from "@mastra/core/mastra";
import { LibSQLStore } from "@mastra/libsql";
import { frontendSlidesComposerAgent } from "./agents/frontend-slides-composer-agent";
import { presentationBriefConversationAgent } from "./agents/presentation-brief-conversation-agent";
import { presentationOutlineSuggestionAgent } from "./agents/presentation-outline-suggestion-agent";
import { presentationGenerationWorkflow } from "./workflows/presentation-generation-workflow";
import { presentationRevisionWorkflow } from "./workflows/presentation-revision-workflow";
import { frontendSlidesStyleDiscoveryWorkflow } from "./workflows/frontend-slides-style-discovery-workflow";
import { presentationOutlineRevisionWorkflow } from "./workflows/presentation-outline-revision-workflow";

function createMastra() {
  return new Mastra({
    agents: {
      presentationBriefConversationAgent,
      presentationOutlineSuggestionAgent,
      frontendSlidesComposerAgent,
    },
    workflows: {
      presentationGenerationWorkflow,
      presentationRevisionWorkflow,
      presentationOutlineRevisionWorkflow,
      frontendSlidesStyleDiscoveryWorkflow,
    },

    telemetry: { enabled: false },
    observability: {
      // Traces may contain uploaded material and prompts. Opt in explicitly.
      default: { enabled: process.env.MASTRA_TRACING === "1" },
    },

    storage: new LibSQLStore({
      url: ":memory:",
    }),
  });
}

// Reuse a single instance across Next.js dev hot reloads and route entrypoints;
// re-instantiating throws "AI Tracing instance 'default' already registered"
// and would also reset the in-memory workflow run store between requests.
const globalForMastra = globalThis as unknown as { __presentationBuddyMastra?: ReturnType<typeof createMastra> };

export const mastra = globalForMastra.__presentationBuddyMastra ?? createMastra();

if (process.env.NODE_ENV !== "production") {
  globalForMastra.__presentationBuddyMastra = mastra;
}
