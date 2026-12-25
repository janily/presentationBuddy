import { beforeEach, describe, expect, it } from "vitest";
import {
  getPresentationArtifact,
  hasPresentationArtifactVersionConflict,
  resetPresentationArtifactStore,
  savePresentationArtifact,
} from "./artifact-store";

const outline = {
  title: "Deck",
  narrativeGoal: "Explain the product",
  sections: ["Intro"],
  slides: [
    {
      pageNumber: 1,
      title: "Intro",
      purpose: "Set context",
      keyPoints: ["One"],
      designSuggestion: "Clean",
    },
  ],
  designGuidance: ["High contrast"],
};

const brief = {
  topic: "Product",
  audience: "Customers",
  pageCount: 3,
  style: "Modern",
  requirements: "Concise",
};

describe("presentation artifact store", () => {
  beforeEach(() => resetPresentationArtifactStore());

  it("publishes the first artifact at version one", () => {
    const artifact = savePresentationArtifact({
      operation: { operationId: "op-1", deckId: "deck-1", baseVersion: 0, targetVersion: 1 },
      brief,
      approvedOutline: outline,
      html: "<html>v1</html>",
      htmlUrl: "/api/preview/v1",
    });

    expect(artifact.version).toBe(1);
    expect(getPresentationArtifact("deck-1")).toEqual({ version: 1, createdAt: artifact.createdAt });
  });

  it("publishes a revision only when its base version is current", () => {
    savePresentationArtifact({
      operation: { operationId: "op-1", deckId: "deck-1", baseVersion: 0, targetVersion: 1 },
      brief,
      approvedOutline: outline,
      html: "<html>v1</html>",
      htmlUrl: "/api/preview/v1",
    });

    const artifact = savePresentationArtifact({
      operation: { operationId: "op-2", deckId: "deck-1", baseVersion: 1, targetVersion: 2 },
      brief: { ...brief, style: "Professional dark" },
      approvedOutline: outline,
      html: "<html>v2</html>",
      htmlUrl: "/api/preview/v2",
    });

    expect(artifact.version).toBe(2);
    expect(artifact.html).toContain("v2");
  });

  it("accepts a later revision when this server instance has no cached baseline", () => {
    expect(hasPresentationArtifactVersionConflict("deck-from-another-instance", 3)).toBe(false);

    const artifact = savePresentationArtifact({
      operation: {
        operationId: "op-4",
        deckId: "deck-from-another-instance",
        baseVersion: 3,
        targetVersion: 4,
      },
      brief,
      approvedOutline: outline,
      html: "<html>v4</html>",
      htmlUrl: "/api/preview/v4",
    });

    expect(artifact.version).toBe(4);
  });

  it("rejects stale revisions without replacing the active artifact", () => {
    savePresentationArtifact({
      operation: { operationId: "op-1", deckId: "deck-1", baseVersion: 0, targetVersion: 1 },
      brief,
      approvedOutline: outline,
      html: "<html>v1</html>",
      htmlUrl: "/api/preview/v1",
    });

    expect(() => savePresentationArtifact({
      operation: { operationId: "op-stale", deckId: "deck-1", baseVersion: 0, targetVersion: 1 },
      brief,
      approvedOutline: outline,
      html: "<html>stale</html>",
      htmlUrl: "/api/preview/stale",
    })).toThrow(/version conflict/i);

    expect(getPresentationArtifact("deck-1")?.version).toBe(1);
    expect(hasPresentationArtifactVersionConflict("deck-1", 0)).toBe(true);
  });
});

it("retains version and source IDs without caching the deck or the brief contents", () => {
  const sourceIds = ["source-1"];
  savePresentationArtifact({
    operation: { operationId: "op", deckId: "large", baseVersion: 0, targetVersion: 1 },
    brief: { ...brief, sourceIds }, approvedOutline: outline, html: "x".repeat(1_000_000),
  });
  sourceIds.push("late");
  const cached = getPresentationArtifact("large");
  expect(cached?.sourceIds).toEqual(["source-1"]);
  expect(cached).not.toHaveProperty("html");
  expect(cached).not.toHaveProperty("brief");
  expect(cached).not.toHaveProperty("approvedOutline");
});
