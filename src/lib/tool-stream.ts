import type { SessionStreamEvent } from "eve/client";

interface Result {
  callId: string;
  kind: "tool-result";
  toolName: string;
  output: unknown;
  isError?: boolean | undefined;
}

export type MessageStreamEvent = (
  | {
      type: "actions.requested";
      data: { actions: { callId: string; kind: "tool-call"; toolName: string }[] };
    }
  | {
      type: "action.result";
      data: {
        result: Result;
        status: "completed" | "failed" | "rejected";
        sequence?: number;
        stepIndex?: number;
        turnId?: string;
      };
    }
  | { type: "turn.cancelled" | "action.partial"; data: unknown }
) & { meta?: { at: string; id: string } };

/** Eve sends the name on request and the output on settlement. Correlate by
 * call id per mounted session so parallel calls can finish in either order. */
export const createToolStream = () => {
  const pending = new Map<string, string>();
  // Eve can replay both halves of a completed call when a connection resumes.
  // Keep IDs only, for the lifetime of this mounted agent.
  const seen = new Set<string>();
  return (event: SessionStreamEvent, emit: (action: MessageStreamEvent) => void) => {
    if (event.type === "call.requested" && event.data.capability.kind === "tool") {
      const { callId, capability } = event.data;
      if (seen.has(callId)) {
        return;
      }
      seen.add(callId);
      pending.set(callId, capability.name);
      emit({
        type: "actions.requested",
        data: { actions: [{ kind: "tool-call", callId, toolName: capability.name }] },
      });
    }
    if (event.type !== "call.settled") {
      return;
    }
    const { callId, outcome, output, error } = event.data;
    const toolName = pending.get(callId);
    if (!toolName) {
      return;
    }
    pending.delete(callId);
    const status = outcome === "completed" || outcome === "rejected" ? outcome : "failed";
    emit({
      type: "action.result",
      data: {
        status,
        result: { kind: "tool-result", toolName, callId, output, isError: error !== undefined },
      },
    });
  };
};
