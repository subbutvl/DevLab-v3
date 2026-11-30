import { create } from "zustand";

export interface CommitMessage {
  subject: string;
  body: string;
}

interface CommitState {
  /** By project id. Kept while the app runs, so other tabs and failed commits keep them. */
  messages: Readonly<Record<string, CommitMessage>>;
  setMessage: (projectId: string, message: CommitMessage) => void;
}

export const NO_MESSAGE: CommitMessage = { subject: "", body: "" };

export const useCommitStore = create<CommitState>()((set) => ({
  messages: {},
  setMessage: (projectId, message) => {
    set(({ messages }) => ({ messages: { ...messages, [projectId]: message } }));
  },
}));
