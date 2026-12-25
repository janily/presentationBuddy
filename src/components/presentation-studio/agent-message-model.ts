import { MAX_HISTORY_MESSAGES } from "@/src/types/agent-chat";
import type { MaterialAttachment } from "@/src/types/materials";
import type { StudioErrorSource } from "./use-studio-phase";
import type { AgentQuickActionDefinition } from "./agent-quick-actions";
import type { AgentActionProposal } from "@/src/types/agent-chat";

export type AgentMessage =
  | { id: string; role: "assistant" | "user"; kind?: "text"; content: string; attachments?: MaterialAttachment[]; reasoningSummary?: string; streamState?: "connecting" | "reasoning" | "answering" | "finalizing" | "done" | "cancelled" | "error"; isStreaming?: boolean; retryPrompt?: string }
  | { id: string; role: "system"; kind: "quick-choice"; action: AgentQuickActionDefinition }
  | { id: string; role: "system"; kind: "action-proposal"; proposal: AgentActionProposal }
  | { id: string; role: "system"; kind: "outline-review"; slideCount: number; canGenerate: boolean; disabledReason?: string | null }
  | { id: string; role: "system"; kind: "complete"; slideCount: number; htmlUrl?: string; generator?: "frontend-slides"; regenerationReason?: string }
  | { id: string; role: "system"; kind: "error"; message: string; retryKind: StudioErrorSource }
  | { id: string; role: "system"; kind: "generation-request"; message: string; queued?: boolean };

type CompletionMessageInput = {
  artifactId: string;
  slideCount: number;
  htmlUrl?: string;
  generator?: "frontend-slides";
  regenerationReason?: string;
};

export function appendCompletionMessage(
  messages: AgentMessage[],
  input: CompletionMessageInput,
) {
  const id = `complete-${input.artifactId}`;
  if (messages.some((message) => message.id === id)) return messages;

  return [
    ...messages,
    {
      id,
      role: "system" as const,
      kind: "complete" as const,
      slideCount: input.slideCount,
      htmlUrl: input.htmlUrl,
      generator: input.generator,
      regenerationReason: input.regenerationReason,
    },
  ];
}

export function recentTextHistory(messages: AgentMessage[]) {
  const history: { role: "assistant" | "user"; content: string }[] = [];
  for (let i = messages.length - 1; i >= 0 && history.length < MAX_HISTORY_MESSAGES; i--) {
    const message = messages[i];
    if (message.role === "system" || message.isStreaming || !message.content.trim()) continue;
    if (message.streamState === "error" || message.streamState === "cancelled") continue;
    history.push({ role: message.role, content: message.content });
  }
  return history.reverse();
}
