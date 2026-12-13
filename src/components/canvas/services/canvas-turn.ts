import type { EditorStore } from "../use-editor";

// Zustand keeps unchanged slices referentially stable. Comparing the relevant
// slices also catches undo/redo and reorder-only edits, without treating hover
// or focus changes as edits.
const unchanged = (expected: EditorStore, current: EditorStore) =>
  expected.history === current.history &&
  expected.blocksById === current.blocksById &&
  expected.blockOrder === current.blockOrder &&
  expected.selectedIds === current.selectedIds &&
  expected.clipboard === current.clipboard &&
  expected.canvas.mode === current.canvas.mode &&
  expected.canvas.zoom === current.canvas.zoom &&
  expected.canvas.stagePosition === current.canvas.stagePosition;

export const createCanvasTurn = (read: () => EditorStore, onConflict: () => void) => {
  let expected: EditorStore | null = null;
  const finish = () => {
    expected = null;
  };
  const matches = () => {
    if (!expected) {
      return false;
    }
    if (unchanged(expected, read())) {
      return true;
    }
    finish();
    onConflict();
    return false;
  };
  return {
    begin: () => {
      if (expected) {
        return null;
      }
      expected = read();
      return expected;
    },
    finish,
    matches,
    apply: (operation: () => void) => {
      if (!matches()) {
        return;
      }
      operation();
      // Subsequent tool calls in the same turn may build on this mutation.
      expected = read();
    },
  };
};
