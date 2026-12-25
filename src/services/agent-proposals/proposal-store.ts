import type { AgentActionProposal } from "@/src/types/agent-chat";

type ArtifactIdentity = {
  deckId: string;
  version: number;
};

const globalProposalStore = globalThis as typeof globalThis & {
  __presentationBuddyAgentProposals?: Map<string, AgentActionProposal>;
  __pendingByDeck?: Map<string, string>;
  __proposalExpiry?: Map<string, number>;
};

const pendingByDeck = globalProposalStore.__pendingByDeck ??= new Map<string, string>();
const expiry = globalProposalStore.__proposalExpiry ??= new Map<string, number>();

function getStore() {
  globalProposalStore.__presentationBuddyAgentProposals ??= new Map<string, AgentActionProposal>();
  const store = globalProposalStore.__presentationBuddyAgentProposals;
  // Insertion order matches expiry. Only visit expired records, never all decks.
  const now = Date.now();
  for (const [id, expires] of expiry) {
    if (expires > now) break;
    const proposal = store.get(id);
    if (proposal && pendingByDeck.get(proposal.deckId) === id) pendingByDeck.delete(proposal.deckId);
    expiry.delete(id);
    store.delete(id);
  }
  return store;
}

export function getAgentProposal(proposalId: string) {
  return getStore().get(proposalId) ?? null;
}

export function saveAgentProposal(proposal: AgentActionProposal) {
  const store = getStore();
  const previousId = pendingByDeck.get(proposal.deckId);
  const previous = previousId && store.get(previousId);
  if (previous && previous.status === "pending") {
    store.set(previous.proposalId, { ...previous, status: "superseded" });
  }
  if (proposal.status === "pending") pendingByDeck.set(proposal.deckId, proposal.proposalId);
  expiry.delete(proposal.proposalId);
  expiry.set(proposal.proposalId, Date.now() + 24 * 60 * 60 * 1000);
  store.set(proposal.proposalId, proposal);
  return proposal;
}

export function beginProposalExecution(proposalId: string, artifact: ArtifactIdentity) {
  const store = getStore();
  const proposal = store.get(proposalId);
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.deckId !== artifact.deckId || proposal.baseVersion !== artifact.version) {
    throw new Error("Proposal artifact version does not match the current presentation");
  }
  if (proposal.status === "executing" || proposal.status === "consumed") return proposal;
  if (proposal.status !== "pending") throw new Error(`Proposal is ${proposal.status}`);

  const executing: AgentActionProposal = {
    ...proposal,
    status: "executing",
    executionStartedAt: new Date().toISOString(),
    executionId: crypto.randomUUID(),
  };
  store.set(proposalId, executing);
  return executing;
}

export function resumeProposalExecution(proposalId: string, artifact: ArtifactIdentity) {
  const store = getStore();
  const proposal = store.get(proposalId);
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.deckId !== artifact.deckId || proposal.baseVersion !== artifact.version) {
    throw new Error("Proposal artifact version does not match the current presentation");
  }
  if (proposal.status !== "cancelled" && proposal.status !== "executing") {
    throw new Error(`Only a cancelled or interrupted proposal can be resumed; proposal is ${proposal.status}`);
  }

  const executing: AgentActionProposal = {
    ...proposal,
    status: "executing",
    executionStartedAt: new Date().toISOString(),
    executionId: crypto.randomUUID(),
  };
  store.set(proposalId, executing);
  return executing;
}

function setTerminalStatus(
  proposalId: string,
  status: Extract<AgentActionProposal["status"], "consumed" | "cancelled">,
) {
  const store = getStore();
  const proposal = store.get(proposalId);
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.status === status) return proposal;
  if (proposal.status === "consumed" || proposal.status === "cancelled" || proposal.status === "superseded") {
    throw new Error(`Proposal is already ${proposal.status}`);
  }
  const updated: AgentActionProposal = { ...proposal, status };
  store.set(proposalId, updated);
  return updated;
}

export function assertProposalExecution(proposalId: string, expectedExecutionId: string) {
  const proposal = getAgentProposal(proposalId);
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.status !== "executing" || proposal.executionId !== expectedExecutionId) {
    throw new Error("Proposal execution attempt no longer matches the publishing workflow");
  }
  return proposal;
}

export function markProposalConsumed(proposalId: string, expectedExecutionId?: string) {
  if (expectedExecutionId) assertProposalExecution(proposalId, expectedExecutionId);
  return setTerminalStatus(proposalId, "consumed");
}

export function markProposalCancelled(proposalId: string, expectedExecutionId?: string) {
  const proposal = getAgentProposal(proposalId);
  if (
    expectedExecutionId
    && proposal?.executionId
    && proposal.executionId !== expectedExecutionId
  ) {
    throw new Error("Proposal execution attempt no longer matches the cancellation request");
  }
  return setTerminalStatus(proposalId, "cancelled");
}

export function resetAgentProposalStore() {
  getStore().clear();
  pendingByDeck.clear();
  expiry.clear();
}
