import { generateId } from "@/lib/id-generator";
import type { IEditorBlocks } from "@/lib/schema";
import { blockSchema } from "@/lib/schema";
import type { WorkspaceAction } from "@/lib/workspace-action";
import type { EditorStore } from "../use-editor";
import { calculateDrawBounds, zoomAroundPoint } from "../utils/canvas-math";
import { calculateArrowBounds } from "../utils/arrow-bounds";

interface EditorEffects {
  copyJson: () => void;
  importImage: () => void;
  setTheme: (theme: string) => void;
}

type Edit = Extract<WorkspaceAction, { action: "edit" }>;

const updatePathGeometry = (updated: IEditorBlocks, layer: IEditorBlocks, patch: Edit["patch"]) => {
  if (
    (updated.type === "arrow" || updated.type === "draw") &&
    !patch.points &&
    (patch.width || patch.height)
  ) {
    const sx = updated.width / layer.width;
    const sy = updated.height / layer.height;
    updated.points = updated.points.map((n, i) => n * (i % 2 === 0 ? sx : sy));
  }
  if (updated.type === "arrow") {
    const { width, height } = calculateArrowBounds(updated);
    updated.width = width;
    updated.height = height;
  }
  if (updated.type === "draw" && patch.points) {
    const bounds = calculateDrawBounds(updated.points);
    updated.width = bounds.width;
    updated.height = bounds.height;
  }
};

const editLayer = (store: EditorStore, { id, patch }: Edit) => {
  const layer = store.blocksById[id];
  if (!Object.hasOwn(store.blocksById, id) || !layer) {
    return "Layer no longer exists.";
  }
  const merged = { ...layer, ...patch };
  for (const field of ["flip", "radius", "shadow", "border"] satisfies (
    | "flip"
    | "radius"
    | "shadow"
    | "border"
  )[]) {
    if (patch[field]) {
      Object.assign(merged, { [field]: { ...layer[field], ...patch[field] } });
    }
  }
  if (layer.type === "text" && patch.font) {
    merged.font = { ...layer.font, ...patch.font };
  }
  if (layer.type === "image") {
    if (patch.width && !patch.height) {
      merged.height = (patch.width * layer.height) / layer.width;
    }
    if (patch.height && !patch.width) {
      merged.width = (patch.height * layer.width) / layer.height;
    }
  }
  const result = blockSchema.safeParse(merged);
  if (!result.success || Object.keys(patch).some((key) => !Object.hasOwn(result.data, key))) {
    return "This layer does not support that change.";
  }
  const updated = result.data;
  updatePathGeometry(updated, layer, patch);
  store.updateBlockValues(id, updated);
};

const drawPath = (
  store: EditorStore,
  command: Extract<WorkspaceAction, { action: "arrow" | "draw" }>,
) => {
  const common = {
    id: generateId(),
    visible: true,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 100,
    stroke: command.stroke ?? "#000000",
    strokeWidth: command.strokeWidth ?? 3,
  };
  if (command.action === "arrow") {
    const { from, to } = command;
    const arrow = {
      ...common,
      ...from,
      label: "Arrow",
      points: [0, 0, to.x - from.x, to.y - from.y],
      pointerLength: 20,
      pointerWidth: 20,
      fill: common.stroke,
      height: 0,
      width: 0,
    };
    const { height, width } = calculateArrowBounds({ ...arrow, type: "arrow" });
    store.addBlock({ ...arrow, type: "arrow", height, width });
    return;
  }
  const { minX, minY, width, height } = calculateDrawBounds(command.points);
  store.addBlock({
    ...common,
    type: "draw",
    label: "Drawing",
    tension: 0,
    width,
    height,
    x: minX,
    y: minY,
    points: command.points.map((n, i) => n - (i % 2 === 0 ? minX : minY)),
  });
};

const applyLayers = (store: EditorStore, command: Extract<WorkspaceAction, { ids: string[] }>) => {
  const ids = [...new Set(command.ids)];
  if (!ids.every((id) => Object.hasOwn(store.blocksById, id))) {
    return "A target layer no longer exists.";
  }
  if (command.action === "select" || command.action === "copy" || command.action === "delete") {
    store.setSelectedIds(ids);
    if (command.action === "copy") {
      store.copySelectedBlocks();
    }
    if (command.action === "delete") {
      store.deleteSelectedBlocks();
    }
    return;
  }
  const operations = {
    duplicate: store.duplicateBlock,
    front: store.bringToTopBlock,
    back: store.bringToBackBlock,
    forward: store.bringForwardBlock,
    backward: store.bringBackwardBlock,
    show: (id: string) => store.updateBlockValues(id, { visible: true }),
    hide: (id: string) => store.updateBlockValues(id, { visible: false }),
  };
  for (const id of ids) {
    operations[command.action](id);
  }
};

export const applyCanvasCommand = (
  store: EditorStore,
  command: WorkspaceAction,
  effects: EditorEffects,
) => {
  if ("ids" in command) {
    return applyLayers(store, command);
  }
  switch (command.action) {
    case "edit": {
      return editLayer(store, command);
    }
    case "paste": {
      return store.pasteBlocks(command.position);
    }
    case "draw":
    case "arrow": {
      return drawPath(store, command);
    }
    case "zoom": {
      const { containerSize, stagePosition, zoom } = store.canvas;
      store.setStageZoom(command.zoom);
      return store.setStagePosition(
        zoomAroundPoint(
          stagePosition,
          { x: containerSize.width / 2, y: containerSize.height / 2 },
          zoom,
          command.zoom,
        ),
      );
    }
    case "pan": {
      return store.setStagePosition(command.position);
    }
    case "mode": {
      return store.setMode(command.mode);
    }
    case "theme": {
      return effects.setTheme(command.theme);
    }
    case "resize": {
      return store.updateCanvasSize({ width: command.width, height: command.height });
    }
    case "background": {
      return store.setCanvasBackground(command.color ?? undefined);
    }
    default: {
      const operations = {
        undo: store.handleUndo,
        redo: store.handleRedo,
        center: store.centerStage,
        export: () => {
          void store.downloadImage();
        },
        copy_json: effects.copyJson,
        import_image: effects.importImage,
        deselect: () => store.setSelectedIds([]),
        select_all: () =>
          store.setSelectedIds(store.blockOrder.filter((id) => store.blocksById[id]?.visible)),
      };
      return operations[command.action]();
    }
  }
};
