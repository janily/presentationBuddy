import { expect, it } from "vitest";
import { studioChunk } from "./studio-stream";
import { getWorkflowFailureInfo } from "@/src/utils/workflow-failure";

it("preserves approval, run identity and errors without exposing model inputs or duplicating HTML", () => {
  const outline = { title: "Review" };
  const input = { sourceContext: "private", requirements: "private" };
  const output = { html: "deck".repeat(100_000) };
  const step = {
    status: "suspended", input, output,
    suspendPayload: { suggestedOutline: outline, reason: "review", input },
  };
  const chunk = {
    type: "data-workflow" as const, id: "run",
    data: { name: "generate", status: "suspended", steps: { outline: step }, output },
  };
  expect(studioChunk(chunk)).toEqual({
    type: "data-workflow", id: "run", data: {
      name: "generate", status: "suspended", runId: "run",
      steps: { outline: { status: "suspended", suspendPayload: { suggestedOutline: outline, reason: "review" } } },
    },
  });
  expect(step.input).toBe(input);
  step.status = chunk.data.status = "failed";
  expect(getWorkflowFailureInfo((studioChunk(chunk) as { data: unknown }).data)?.stepId).toBe("outline");
  const complete = { type: "data-presentationHtml" as const, data: output };
  expect(studioChunk(complete)).toBe(complete);
});
