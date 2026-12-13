import { z } from "zod";

import type { IEditorBlocks, IEditorSize } from "./schema";
import type { SelectionBounds } from "./types";

// Omit user file data and executable markup. The screenshot conveys their appearance.
// JSON serialization removes optional undefined fields before crossing Eve's boundary.
const describeBlock = (block: IEditorBlocks) => {
  if (block.type === "image") {
    const { url, ...image } = block;
    return image;
  }
  if (block.type === "html") {
    const { html, ...layer } = block;
    return { ...layer, htmlLength: html.length };
  }
  return block;
};

interface ContextInput {
  canvasSize: IEditorSize;
  background: string | undefined;
  selectionBounds: SelectionBounds | null;
  blocks: IEditorBlocks[];
  selectedIds: string[];
  view: {
    zoom: number;
    position: { x: number; y: number };
    mode: string;
    clipboardCount: number;
    theme: string;
  };
}

export const buildCanvasContext = ({
  background,
  canvasSize,
  view,
  blocks,
  selectedIds,
  selectionBounds,
}: ContextInput) => {
  const selected = new Set(selectedIds);
  const serialized = JSON.stringify(blocks.map(describeBlock));
  const layers = z.array(z.record(z.string(), z.json())).parse(JSON.parse(serialized));
  return {
    background: background ?? null,
    canvasSize,
    view,
    layers,
    selectedBlocks: layers.filter((_block, i) => selected.has(blocks[i].id)),
    selectionBounds,
  };
};
