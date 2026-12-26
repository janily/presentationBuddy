import { discoverFrontendSlideStyles, listFrontendSlideStyles } from "@/src/services/frontend-slides/style-catalog";
import type { AgentBriefData } from "@/src/types/agent-chat";
import { recommendationCount } from "./style-browser-data";

// Refresh the recommendations when someone asks for more in chat, without
// excluding earlier options from search, favorites or the full library.
export function recommendStyles(brief: AgentBriefData, previousTopId?: string) {
  const ranked = discoverFrontendSlideStyles({
    topic: brief.topic,
    audience: brief.audience,
    purpose: brief.purpose ?? "teaching-tutorial",
    density: brief.density ?? "speaker-led",
  }, undefined, { limit: listFrontendSlideStyles().length });
  const previous = ranked.findIndex(({ style }) => style.id === previousTopId);
  const offset = previous < 0 ? 0 : (previous + recommendationCount) % ranked.length;
  return [...ranked.slice(offset), ...ranked.slice(0, offset)];
}
