import assert from "node:assert/strict";
import { test } from "node:test";

import { createToolStream } from "./tool-stream";
import type { MessageStreamEvent } from "./tool-stream";

test("matches interleaved calls and ignores duplicate settlements", () => {
  const stream = createToolStream();
  const results: string[] = [];
  const meta = { at: "2026-01-01T00:00:00Z", position: { line: 1, index: 0 } };
  const collect = (event: MessageStreamEvent) => {
    if (event.type === "action.result" && event.data.status === "completed") {
      results.push(event.data.result.toolName);
    }
  };
  for (const callId of ["first", "second", "cancelled"]) {
    stream(
      {
        type: "call.requested",
        meta,
        data: { callId, owner: { runId: "turn" }, capability: { kind: "tool", name: callId } },
      },
      collect,
    );
  }
  for (const callId of ["second", "cancelled", "first", "first", "unknown"]) {
    stream(
      {
        type: "call.settled",
        meta,
        data: { callId, outcome: callId === "cancelled" ? "interrupted" : "completed", output: {} },
      },
      collect,
    );
  }
  assert.deepEqual(results, ["second", "first"]);
});

test("reconnecting does not apply the same edit twice", () => {
  const stream = createToolStream();
  const results: MessageStreamEvent[] = [];
  const meta = { at: "2026-01-01T00:00:00Z", position: { line: 1, index: 0 } };
  const emit = (event: MessageStreamEvent) => results.push(event);
  const replay = () => {
    stream(
      {
        type: "call.requested",
        meta,
        data: {
          callId: "id",
          owner: { runId: "turn" },
          capability: { kind: "tool", name: "edit" },
        },
      },
      emit,
    );
    stream(
      { type: "call.settled", meta, data: { callId: "id", outcome: "completed", output: {} } },
      emit,
    );
  };
  replay();
  replay();
  assert.deepEqual(
    results.map((event) => event.type),
    ["actions.requested", "action.result"],
  );
});
