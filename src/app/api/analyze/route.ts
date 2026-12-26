import { studioStream } from "./studio-stream";
import { resolveMaterials, bindMaterialRun, verifyMaterialRun } from "@/src/services/materials/store";
import { materialOwner, materialError } from "@/src/services/materials/http";
import { mastra } from "@/src/mastra";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import type { NextRequest } from "next/server";
import { toAISdkFormat } from "@mastra/ai-sdk";
import { NextResponse } from "next/server";
import z from "zod";
import { formatValidationErrors, validatePresentationWorkflowRequest } from "./request-validation";
import {
  getPresentationArtifact,
  hasPresentationArtifactVersionConflict,
} from "@/src/services/presentation-artifacts/artifact-store";
import { buildRevisionWorkflowPlan } from "./revision-workflow-plan";
import { getAgentProposal } from "@/src/services/agent-proposals/proposal-store";

export const maxDuration = 300;

function validationErrorResponse(error: z.ZodError, action: "start" | "resume" | "revise") {
  const fields = formatValidationErrors(error);

  console.warn("Presentation workflow input validation failed:", {
    action,
    fields,
  });

  return NextResponse.json(
    {
      error: action === "resume"
        ? "Invalid presentation workflow resume request"
        : action === "revise"
          ? "Invalid presentation revision request"
          : "Invalid presentation generation request",
      code: "validation_failed",
      fields,
    },
    { status: 400 },
  );
}

function serverErrorResponse(
  code: "workflow_resume_failed" | "workflow_start_failed" | "model_call_failed" | "file_save_failed" | "unknown_error",
  message: string,
) {
  return NextResponse.json(
    {
      error: message,
      code,
    },
    { status: 500 },
  );
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isCancellationError(error: unknown) {
  if (!(error instanceof Error)) return false;

  const message = error.message.toLowerCase();
  return error.name === "AbortError" || message.includes("cancelled") || message.includes("aborted");
}

function streamErrorMessage(error: unknown) {
  const classification = classifyProcessingError(error);

  const logContext = {
    code: classification.code,
    errorName: error instanceof Error ? error.name : "Unknown",
  };
  if (isCancellationError(error)) {
    console.warn("Presentation workflow stream cancelled by the client:", logContext);
    return "Presentation generation was cancelled.";
  }

  console.error("Presentation workflow stream failed:", logContext);

  return classification.message;
}

function classifyProcessingError(error: unknown) {
  const message = getErrorMessage(error);
  const lowerMessage = message.toLowerCase();

  if (lowerMessage.includes("save") || lowerMessage.includes("writefile") || lowerMessage.includes("enoent") || lowerMessage.includes("eacces")) {
    return {
      code: "file_save_failed" as const,
      message: "The presentation was generated, but saving the HTML file failed. Please retry HTML generation.",
    };
  }

  if (
    lowerMessage.includes("model")
    || lowerMessage.includes("provider")
    || lowerMessage.includes("generate")
    || lowerMessage.includes("generation")
    || lowerMessage.includes("outline")
    || lowerMessage.includes("stream")
    || lowerMessage.includes("timed out")
    || lowerMessage.includes("idle")
  ) {
    return {
      code: "model_call_failed" as const,
      message: "The AI model request failed. Please retry the current generation step.",
    };
  }

  return {
    code: "unknown_error" as const,
    message: "Failed to process the presentation workflow request.",
  };
}

function workflowResponse(
  request: NextRequest,
  run: { runId: string; cancel: () => Promise<unknown> },
  fullStream: unknown,
  resume = false,
) {
  return createUIMessageStreamResponse({
    headers: { "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" },
    stream: createUIMessageStream({
      execute: async ({ writer }) => {
        const reader = studioStream(toAISdkFormat(fullStream as never, { from: "workflow" })).getReader();
        // Leave enough headroom to return a clear error before maxDuration.
        const deadline = process.env.VERCEL === "1" ? AbortSignal.timeout(285_000) : null;
        const signal = deadline ? AbortSignal.any([request.signal, deadline]) : request.signal;
        const cancel = () => {
          void run.cancel().catch(() => console.warn("workflow.cancel_failed"));
          void reader.cancel().catch(() => {});
        };
        signal.addEventListener("abort", cancel, { once: true });
        try {
          if (signal.aborted) { cancel(); return; }
          if (!resume) writer.write({ type: "data-workflowRunId", data: run.runId });
          while (!signal.aborted) {
            const chunk = await reader.read();
            if (chunk.done) break;
            writer.write(chunk.value);
          }
          if (deadline?.aborted) writer.write({ type: "error", errorText: "生成超时，请减少页数或稍后重试。" });
        } finally {
          signal.removeEventListener("abort", cancel);
          reader.releaseLock();
        }
      },
      onError: streamErrorMessage,
    }),
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const validation = validatePresentationWorkflowRequest(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error, validation.action);
    }

    try {
      if (validation.action === "resume") {
        await verifyMaterialRun(validation.data.workflowRunId, materialOwner(request));
      } else {
        const brief = validation.action === "revise" ? validation.data.presentationBrief : validation.data;
        // Never trust caller-supplied source content; resolve authorized records ourselves.
        delete brief.sourceContext;
        if (brief.sourceIds?.length) brief.sourceContext = await resolveMaterials(brief.sourceIds, materialOwner(request));
      }
    } catch (error) { return materialError(error); }

    if (validation.action === "revise") {
      const { revision, artifact } = validation.data;
      const currentArtifact = getPresentationArtifact(artifact.deckId);
      const currentVersion = currentArtifact?.version ?? 0;

      if (hasPresentationArtifactVersionConflict(artifact.deckId, artifact.baseVersion)) {
        console.warn("presentation_revision.artifact_version_conflict", {
          operationId: artifact.operationId,
          proposalId: artifact.proposalId ?? null,
          deckId: artifact.deckId,
          expectedVersion: currentVersion,
          receivedVersion: artifact.baseVersion,
        });
        return NextResponse.json({
          error: "The presentation changed before this revision started. Refresh the current version and try again.",
          code: "artifact_version_conflict",
          currentVersion,
        }, { status: 409 });
      }

      const hasNewSources = validation.data.presentationBrief.sourceIds?.some(id => !currentArtifact?.sourceIds?.includes(id));
      const plan = buildRevisionWorkflowPlan(hasNewSources
        ? { ...validation.data, revision: { ...revision, requiresOutlineReview: true } }
        : validation.data);
      if (hasNewSources) Object.assign(plan.inputData, { autoApproveOutline: false });
      const workflow = hasNewSources
        ? mastra.getWorkflow("presentationGenerationWorkflow")
        : plan.workflowKind === "outline-revision"
        ? mastra.getWorkflow("presentationOutlineRevisionWorkflow")
        : mastra.getWorkflow("presentationRevisionWorkflow");
      const run = await workflow.createRunAsync();
      await bindMaterialRun(run.runId, materialOwner(request), plan.inputData.sourceIds ?? []);
      const stream = run.stream({ inputData: plan.inputData } as never);

      const proposalExecutionStartedAt = artifact.proposalId
        ? getAgentProposal(artifact.proposalId)?.executionStartedAt
        : undefined;
      const proposalConfirmToWorkflowStartMs = proposalExecutionStartedAt
        ? Date.now() - Date.parse(proposalExecutionStartedAt)
        : null;

      console.log("Presentation revision workflow started", {
        operationId: artifact.operationId,
        workflowRunId: run.runId,
        deckId: artifact.deckId,
        baseVersion: artifact.baseVersion,
        targetVersion: artifact.targetVersion,
        revisionKind: revision.kind,
        workflowKind: plan.workflowKind,
        proposalConfirmToWorkflowStartMs,
      });

      return workflowResponse(request, run, stream.fullStream);
    }

    if (validation.action === "resume") {
      const workflow = mastra.getWorkflow("presentationGenerationWorkflow");
      const { workflowRunId, approvedOutline } = validation.data;

      console.log("Received presentation workflow resume request:", {
        workflowRunId,
        slideCount: approvedOutline.slides.length,
      });

      try {
        const run = await workflow.createRunAsync({ runId: workflowRunId });
        const stream = run.resumeStream({
          step: "presentation-outline-suggestion-step",
          resumeData: {
            approvedOutline,
          } as never,
        });
        return workflowResponse(request, run, stream.fullStream, true);
      } catch (error) {
        console.error("Presentation workflow resume failed:", {
          workflowRunId,
          errorName: error instanceof Error ? error.name : "Unknown",
        });

        return serverErrorResponse(
          "workflow_resume_failed",
          "Could not resume the presentation workflow. Please create the outline again.",
        );
      }

    }

    const { pageCount } = validation.data;
    const workflow = mastra.getWorkflow("presentationGenerationWorkflow");

    console.log("Received presentation generation request:", {
      pageCount,
    });

    type PresentationWorkflowRun = Awaited<ReturnType<typeof workflow.createRunAsync>>;
    let run: PresentationWorkflowRun;
    let stream: ReturnType<PresentationWorkflowRun["stream"]>;
    try {
      run = await workflow.createRunAsync();
      await bindMaterialRun(run.runId, materialOwner(request), validation.data.sourceIds ?? []);
      stream = run.stream({
        // Forward the validated brief as a whole so new design/discovery fields
        // cannot silently disappear between the HTTP boundary and the workflow.
        inputData: validation.data,
      });
    } catch (error) {
      const classification = classifyProcessingError(error);

      console.error("Presentation workflow start failed:", {
        code: classification.code,
        errorName: error instanceof Error ? error.name : "Unknown",
      });

      return serverErrorResponse(
        classification.code === "unknown_error" ? "workflow_start_failed" : classification.code,
        classification.code === "unknown_error"
          ? "Could not start the presentation workflow. Please try again."
          : classification.message,
      );
    }

    return workflowResponse(request, run, stream.fullStream);
  } catch (error) {
    const classification = classifyProcessingError(error);

    console.error("Presentation generation request failed:", {
      code: classification.code,
      errorName: error instanceof Error ? error.name : "Unknown",
    });

    return serverErrorResponse(classification.code, classification.message);
  }
}
