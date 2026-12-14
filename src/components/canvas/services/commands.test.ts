import { createCanvasTurn } from "./canvas-turn";
import { z } from "zod";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { buildCanvasContext } from "@/lib/canvas-context";
import { actionSchema } from "@/lib/workspace-action";
import type { WorkspaceAction } from "@/lib/workspace-action";
import { initializeEditorStore, selectOrderedBlocks, useEditorStore } from "../use-editor";
import { applyCanvasCommand } from "./commands";

const state = useEditorStore.getState;
const run = (command: WorkspaceAction) =>
  applyCanvasCommand(state(), actionSchema.parse(command), {
    copyJson: () => assert.fail("Unexpected clipboard request"),
    importImage: () => assert.fail("Unexpected image request"),
    setTheme: () => assert.fail("Unexpected theme request"),
  });
beforeEach(() => initializeEditorStore());

test("styles merge without replacing other nested controls or the layer type", () => {
  state().addTextBlock();
  const [id] = state().selectedIds;
  const previous = state().blocksById[id];
  assert.equal(previous.type, "text");
  run({
    action: "edit",
    id,
    patch: { font: { weight: "700" }, shadow: { blur: 4 }, textAlign: "right" },
  });
  run({ action: "edit", id, patch: { shadow: { enabled: true } } });
  const edited = state().blocksById[id];
  assert.equal(edited.type, "text");
  assert.deepEqual(edited.font, { ...previous.font, weight: "700" });
  assert.deepEqual(edited.shadow, { blur: 4, enabled: true });
  assert.equal(edited.textAlign, "right");
  assert.ok(run({ action: "edit", id, patch: { strokeWidth: 5 } }));
  assert.equal(state().blocksById[id], edited);
});

test("copy and paste preserve group offsets and history restores a multi-layer deletion", () => {
  run({ action: "draw", points: [20, 40, 30, 60] });
  run({ action: "arrow", from: { x: 50, y: 80 }, to: { x: 70, y: 90 } });
  const ids = state().blockOrder;
  run({ action: "copy", ids });
  run({ action: "paste", position: { x: 100, y: 120 } });
  assert.deepEqual(
    state().selectedIds.map((id) => state().blocksById[id].x),
    [100, 130],
  );
  assert.ok(run({ action: "delete", ids: [...ids, "missing"] }));
  assert.equal(state().blockOrder.length, 4);
  run({ action: "delete", ids });
  assert.equal(state().blockOrder.length, 2);
  run({ action: "undo" });
  assert.equal(state().blockOrder.length, 4);
});

test("zoom preserves viewport center and invalid tool payloads cannot change protected fields", () => {
  state().setCanvasContainerSize({ width: 800, height: 600 });
  run({ action: "pan", position: { x: 100, y: 50 } });
  run({ action: "zoom", zoom: 2 });
  assert.deepEqual(state().canvas.stagePosition, { x: -200, y: -200 });
  assert.equal(actionSchema.safeParse({ action: "draw", points: [0, 0, 1, 1, 2] }).success, false);
  assert.equal(
    actionSchema.safeParse({ action: "edit", id: "layer", patch: { url: "external" } }).success,
    false,
  );
});

test("context excludes inline file payloads and preserves styling", () => {
  state().addImageBlock({ url: "sensitive", width: 100, height: 50 });
  const { canvas, selectedIds } = state();
  const context = buildCanvasContext({
    blocks: selectOrderedBlocks(state()),
    background: undefined,
    canvasSize: canvas.size,
    selectionBounds: null,
    selectedIds,
    view: { mode: "select", zoom: 1, position: { x: 0, y: 0 }, theme: "light", clipboardCount: 0 },
  });
  assert.equal(context.selectedBlocks.length, 1);
  assert.ok(!JSON.stringify(context).includes("sensitive"));
  assert.ok(z.json().safeParse(context).success);
});

test("the capture lock and stale-turn check protect manual changes across a sequence of tool calls", () => {
  const conflicts: string[] = [];
  const turn = createCanvasTurn(state, () => conflicts.push("stale"));
  assert.ok(turn.begin());
  assert.equal(turn.begin(), null);
  state().addTextBlock();
  assert.equal(turn.matches(), false);
  turn.apply(() => run({ action: "undo" }));
  assert.equal(state().blockOrder.length, 1);
  assert.ok(turn.begin());
  turn.apply(() => run({ action: "draw", points: [1, 2, 3, 4] }));
  turn.apply(() => run({ action: "draw", points: [2, 3, 4, 5] }));
  assert.equal(state().blockOrder.length, 3);
  const [first] = state().blockOrder;
  state().bringToTopBlock(first);
  turn.apply(() => run({ action: "delete", ids: [first] }));
  turn.apply(() => run({ action: "undo" }));
  assert.equal(state().blockOrder.at(-1), first);
  assert.deepEqual(conflicts, ["stale", "stale"]);
  assert.ok(turn.begin());
  turn.finish();
  assert.equal(turn.matches(), false);
});
