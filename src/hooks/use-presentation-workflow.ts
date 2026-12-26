import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, useMemo, useState } from "react";
import {
  MyUIMessage,
  AgentRequestData,
  PresentationBriefData,
  PresentationOutlineData,
  PresentationRevisionRequestData,
} from "../types/presentation-workflow";
import { getWorkflowFailureInfo } from "../utils/workflow-failure";
import { presentationOutlineSchema } from "../mastra/workflows/presentation-generation-schemas";

const getNonEmptyString = (value: unknown) => typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const getWorkflowPayloadRunId = (workflowData: unknown) => {
  if (!workflowData || typeof workflowData !== "object") return null;

  const data = workflowData as { runId?: unknown; id?: unknown; data?: { runId?: unknown; id?: unknown } };
  return getNonEmptyString(data.runId) ?? getNonEmptyString(data.data?.runId) ?? getNonEmptyString(data.id) ?? getNonEmptyString(data.data?.id);
};

const getWorkflowSteps = (workflowData: unknown) => {
  if (!workflowData || typeof workflowData !== "object") return null;

  const data = workflowData as {
    steps?: Record<string, { status?: string; suspendPayload?: Record<string, unknown> }>;
    data?: { steps?: Record<string, { status?: string; suspendPayload?: Record<string, unknown> }> };
  };

  return data.steps ?? data.data?.steps ?? null;
};

export const usePresentationWorkflow = () => {
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const { sendMessage, messages, setMessages, status, error, clearError, stop } = useChat<MyUIMessage>({
    transport: new DefaultChatTransport<MyUIMessage>({
      api: "/api/analyze",
      prepareSendMessagesRequest: ({ messages }) => {
        const lastMessage = messages[messages.length - 1];

        const presentationBriefPart = lastMessage.parts.find(
          (item) => item.type === "data-presentationBrief",
        );
        const approvedOutlinePart = lastMessage.parts.find(
          (item) => item.type === "data-approvedOutline",
        );
        const workflowRunIdPart = lastMessage.parts.find(
          (item) => item.type === "data-workflowRunId",
        );
        const agentRequestPart = lastMessage.parts.find(
          (item) => item.type === "data-agentRequest",
        );
        const presentationRevisionPart = lastMessage.parts.find(
          (item) => item.type === "data-presentationRevision",
        );

        const presentationBrief = (presentationBriefPart as { data?: unknown } | undefined)?.data;
        const approvedOutline = (approvedOutlinePart as { data?: unknown } | undefined)?.data;
        const workflowRunId = getNonEmptyString((workflowRunIdPart as { data?: unknown } | undefined)?.data);
        const agentRequest = (agentRequestPart as { data?: unknown } | undefined)?.data;
        const revisionRequest = (presentationRevisionPart as { data?: unknown } | undefined)?.data;

        if (revisionRequest) {
          return {
            body: {
              revisionRequest,
            },
          };
        }

        if (approvedOutline && workflowRunId) {
          return {
            body: {
              approvedOutline,
              workflowRunId,
            },
          };
        }

        if (agentRequest) {
          return {
            body: {
              agentRequest,
            },
          };
        }

        return {
          body: {
            presentationBrief,
          },
        };
      },
    }),
  });

  // An outline and its resume belong to one run. A new request clears
  // previous snapshots so a stale suspension cannot approve another run.
  const { outlineStep, htmlGenerationStep, lastWorkflowPart, lastWorkflowRunIdPart } = useMemo(() => {
    const parts = messages.flatMap((message) => message.parts);
    return {
      outlineStep: parts.findLast((part) => part.type === "data-presentationOutline"),
      htmlGenerationStep: parts.findLast((part) => part.type === "data-presentationHtml"),
      lastWorkflowPart: parts.findLast((part) => part.type === "data-workflow"),
      lastWorkflowRunIdPart: parts.findLast((part) => part.type === "data-workflowRunId"),
    };
  }, [messages]);

  const workflowFailure = useMemo(
    () => getWorkflowFailureInfo(lastWorkflowPart?.data),
    [lastWorkflowPart],
  );

  const activeRunId = useMemo(() => {
    const workflowPayloadRunId = getWorkflowPayloadRunId(lastWorkflowPart?.data);
    if (workflowPayloadRunId) return workflowPayloadRunId;

    return getNonEmptyString(lastWorkflowRunIdPart?.data);
  }, [lastWorkflowPart, lastWorkflowRunIdPart]);

  const sendPresentationBrief = (brief: PresentationBriefData) => {
    setApprovalError(null);
    clearError();
    setMessages([]);
    sendMessage({
      role: "user",
      parts: [
        {
          type: "data-presentationBrief",
          data: brief,
        },
      ],
    });
  };

  const sendAgentRequest = (message: string, context?: AgentRequestData["context"]) => {
    const trimmedMessage = message.trim();
    if (!trimmedMessage) return;

    setApprovalError(null);
    clearError();
    setMessages([]);
    sendMessage({
      role: "user",
      parts: [
        {
          type: "data-agentRequest",
          data: {
            message: trimmedMessage,
            context,
          },
        },
      ],
    });
  };

  const sendRevision = (revisionRequest: PresentationRevisionRequestData) => {
    setApprovalError(null);
    clearError();
    setMessages([]);
    sendMessage({
      role: "user",
      parts: [
        {
          type: "data-presentationRevision",
          data: revisionRequest,
        },
      ],
    });
  };

  const suspenseData = useMemo(() => {
    if (!lastWorkflowPart) {
      return null;
    }

    const workflowData = lastWorkflowPart.data;

    const steps = getWorkflowSteps(workflowData);
    if (!steps) return null;

    const outlineStep = steps["presentation-outline-suggestion-step"];
    if (outlineStep?.status !== "suspended") return null;
    const result = presentationOutlineSchema.safeParse(outlineStep.suspendPayload?.suggestedOutline);
    if (!result.success) return null;
    const outline = result.data;
    const reason = getNonEmptyString(outlineStep.suspendPayload?.reason) ?? "";

    return {
      outline,
      reason,
    };
  }, [lastWorkflowPart]);

  const canApproveOutline = Boolean(
    activeRunId && suspenseData?.outline && !workflowFailure && !error && status === "ready",
  );

  const approveOutline = useCallback((approvedOutline: PresentationOutlineData) => {
    if (!activeRunId) {
      setApprovalError("工作流已失效，请重新生成大纲。");
      return;
    }

    setApprovalError(null);
    clearError();
    sendMessage({
      role: "user",
      parts: [
        {
          type: "data-approvedOutline",
          data: approvedOutline,
        },
        {
          type: "data-workflowRunId",
          data: activeRunId,
        },
      ],
    });
  }, [activeRunId, clearError, sendMessage]);

  const resetWorkflow = useCallback(() => {
    stop();
    clearError();
    setApprovalError(null);
    setMessages([]);
  }, [clearError, setMessages, stop]);

  return {
    sendPresentationBrief,
    sendAgentRequest,
    sendRevision,
    approveOutline,
    messages,
    status,
    error,
    clearError,
    stop,
    resetWorkflow,
    suspenseData,
    activeRunId,
    approvalError,
    canApproveOutline,
    outlineStep,
    htmlGenerationStep,
    workflowFailure,
  };
};
