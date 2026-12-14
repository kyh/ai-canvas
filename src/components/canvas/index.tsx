"use client";

import * as React from "react";
import EditorLeftSide from "./views/editor-left-side";
import EditorRightSide from "./views/editor-right-side";
import EditorCanvas from "./views/editor-canvas";
import EditorBottomToolbar from "./views/editor-bottom-toolbar";
import { initializeEditorStore } from "./use-editor";
import type { Template } from "@/lib/schema";

const Canvas = ({ template }: { template?: Template }) => {
  const [inspector, setInspector] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    initializeEditorStore(template);
  }, [template]);

  return (
    <div className="editor-canvas-wrapper canvas-stage flex h-dvh overflow-hidden">
      <EditorLeftSide />
      <EditorCanvas />
      <EditorRightSide mount={setInspector} />
      <EditorBottomToolbar inspector={inspector} />
    </div>
  );
};

export default Canvas;
