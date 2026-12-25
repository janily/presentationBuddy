import type { UIMessageChunk } from "ai";

// Mastra snapshots include every step's inputs/outputs, including private
// source text and the full HTML. Send only what the studio consumes.
// Do not mutate Mastra's shared step objects: later events reuse them.
export function studioChunk(chunk: UIMessageChunk): UIMessageChunk {
  if (chunk.type !== "data-workflow") return chunk;
  const { name, status, steps, runId } = chunk.data as {
    name: string;
    status: string;
    runId?: string;
    steps?: Record<string, {
      status: string;
      suspendPayload?: { reason?: string; suggestedOutline?: unknown };
    }>;
  };
  return {
    ...chunk,
    data: {
      name, status, runId: runId ?? chunk.id,
      steps: Object.fromEntries(Object.entries(steps ?? {}).map(([id, step]) => {
        const review = step.status === "suspended" && step.suspendPayload;
        return [id, {
          status: step.status,
          suspendPayload: review ? { reason: review.reason, suggestedOutline: review.suggestedOutline } : undefined,
        }];
      })),
    },
  };
}

export function studioStream(stream: ReadableStream<UIMessageChunk>) {
  return stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) { controller.enqueue(studioChunk(chunk)); },
  }));
}
