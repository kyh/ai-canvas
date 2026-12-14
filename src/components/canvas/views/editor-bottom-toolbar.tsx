"use client";
import { ToolActivity } from "./tool-activity";
import { actionSchema } from "@/lib/workspace-action";
import { createToolStream } from "@/lib/tool-stream";

import * as React from "react";
import {
  ClipboardCopy,
  Download,
  Hand as HandIcon,
  ImageDown,
  Loader2,
  MousePointer2 as CursorArrowIcon,
  Pencil,
  Redo,
  Square,
  ArrowUp,
  KeyIcon,
  XIcon,
  Sparkles,
  Undo,
} from "lucide-react";
import type { MessageContent } from "eve/client";
import type { MessageStreamEvent } from "@/lib/tool-stream";
import { useEveAgent } from "eve/react";
import { toast } from "sonner";
import { z } from "zod";
import { cn } from "cn";
import { generatedBlockPayloadSchema, updateHtmlBlockPayloadSchema } from "@/lib/assistant-schemas";
import { buildCanvasContext } from "@/lib/canvas-context";
import { Button } from "@/components/ui/button";
import CustomTooltip from "@/components/ui/tooltip";
import { selectOrderedBlocks, useEditorStore } from "../use-editor";
import { useTheme } from "next-themes";
import { createPortal } from "react-dom";
import { BlockIcon } from "../utils";
import { useShallow } from "zustand/react/shallow";
import { createCanvasTurn } from "../services/canvas-turn";
import { captureSelectedBlocksAsImage, calculateSelectedBlocksBounds } from "../services/export";
import { EXPORT_PADDING } from "../utils/constants";
import type { SelectionBounds } from "@/lib/types";
import type { WorkspaceAction } from "@/lib/workspace-action";
import { ApiKeyDialog, GATEWAY_API_KEY_STORAGE_KEY } from "../../api-key-dialog";
import { applyCanvasCommand } from "../services/commands";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { Separator } from "@/components/ui/separator";
import {
  InputGroup,
  InputGroupTextarea,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * BYO-key transport: the stored gateway key rides as a bearer header on
 * every eve request (the channel verifier hands it to the dynamic model
 * resolver). Read from localStorage on every request — eve captures this
 * resolver once at store creation, so React state would go stale.
 */
const resolveAuthHeaders = (): Readonly<Record<string, string>> => {
  if (typeof window === "undefined") {
    return {};
  }
  const key = window.localStorage.getItem(GATEWAY_API_KEY_STORAGE_KEY);
  return key !== null && key.length > 0 ? { authorization: `Bearer ${key}` } : {};
};

/**
 * Auth-shaped failures: a 401 from the channel (keyless in prod), a
 * rejected gateway key at the model call, or a missing server key in dev.
 * All of them route back to the key dialog.
 */
const isAuthError = (error: Error): boolean =>
  /unauthorized|forbidden|authentication|api.?key|credential|401|403/iu.test(error.message);

// Render pending calls in the toolbar only. Temporary layers would pollute undo history.
const applyAgentEvent = (
  event: MessageStreamEvent,
  applyCommand: (command: WorkspaceAction) => void,
) => {
  if (
    event.type !== "action.result" ||
    event.data.status !== "completed" ||
    event.data.result.isError
  ) {
    return;
  }
  const { toolName, output } = event.data.result;
  const store = useEditorStore.getState();
  switch (toolName) {
    case "edit_canvas": {
      const result = actionSchema.safeParse(output);
      if (!result.success) {
        toast.error("Invalid canvas edit.");
        return;
      }
      applyCommand(result.data);
      return;
    }
    case "generate_text_block":
    case "generate_frame_block":
    case "generate_image_block":
    case "build_html_block": {
      const result = generatedBlockPayloadSchema.safeParse(output);
      if (!result.success) {
        toast.error("The new layer was invalid.");
        return;
      }
      const { block } = result.data;
      if (!Object.hasOwn(store.blocksById, block.id)) {
        store.addBlock(block);
      }
      return;
    }
    case "update_html_block": {
      const result = updateHtmlBlockPayloadSchema.safeParse(output);
      if (!result.success) {
        return;
      }
      const { updateBlockId, ...updates } = result.data;
      if (store.blocksById[updateBlockId]?.type !== "html") {
        toast.error("The HTML layer no longer exists.");
        return;
      }
      store.updateBlockValues(updateBlockId, updates);
      break;
    }
    default: {
      break;
    }
  }
};

const copyCanvasJson = async () => {
  const { canvas, blocksById, blockOrder } = useEditorStore.getState();
  const data = {
    background: canvas.background,
    blocks: blockOrder.map((id) => blocksById[id]),
    size: canvas.size,
  };
  try {
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    toast.success("Canvas JSON copied.");
  } catch {
    toast.error("Clipboard unavailable. Check browser permissions.");
  }
};

const inspectorPrompts = {
  text: [
    "Refine wording",
    "Make the selected text more concise. Preserve its meaning and typography.",
  ],
  arrow: ["Refine connector", "Align the selected arrow endpoints with nearby layer edges."],
  image: [
    "Frame image",
    "Add a thin border, soft shadow and rounded corners to the selected image.",
  ],
  draw: ["Smooth stroke", "Smooth this drawing and match its stroke to the canvas palette."],
  frame: ["Soften edges", "Give this frame rounded corners and a soft shadow."],
  html: [
    "Adapt layout",
    "Update the selected HTML block to use an adaptive layout at narrow widths.",
  ],
  canvas: [
    "Harmonize palette",
    "Make the canvas palette cohesive and ensure accessible text contrast.",
  ],
  group: [
    "Even spacing",
    "Space the selected layers evenly on their longest axis without resizing them.",
  ],
} satisfies Record<string, [string, string]>;

const CanvasActions = ({
  count,
  onPrompt,
  onUndo,
  hasUndo,
  busy,
  onStop,
}: {
  count: number;
  onPrompt: (text: string) => void;
  onUndo: () => void;
  hasUndo: boolean;
  busy: boolean;
  onStop: () => void;
}) => {
  const prompts = count
    ? [
        [
          "Center",
          "Center the selected layers as a group on the canvas. Preserve relative spacing.",
        ],
        ["Restyle", "Restyle the selection with a warm neutral palette and improve contrast."],
      ]
    : [
        ["Dashboard", "Build an interactive dashboard with a week of activity and a date filter."],
        ["Poster", "Create an editorial poster with a bold headline and geometric frames."],
      ];
  if (busy) {
    return (
      <div className="agent-strip mb-2">
        <strong>
          <Loader2 className="animate-spin" size={14} />
          Working…
        </strong>
        <button className="ml-auto" type="button" onClick={onStop}>
          <Square size={12} /> Stop
        </button>
      </div>
    );
  }
  return (
    <div className="agent-strip mb-2">
      <strong>
        <Sparkles size={14} />
        {count ? `${count} selected` : "Canvas"}
      </strong>
      {prompts.map(([label, task]) => (
        <button type="button" key={label} title={task} onClick={() => onPrompt(task)}>
          {label}
        </button>
      ))}
      <button
        type="button"
        className="ml-auto"
        onClick={onUndo}
        disabled={!hasUndo}
        aria-label="Undo edit"
      >
        <Undo size={14} />
      </button>
    </div>
  );
};
const EditorBottomToolbar = ({ inspector }: { inspector: HTMLDivElement | null }) => {
  const { setTheme, resolvedTheme } = useTheme();
  const selectedKind = useEditorStore((state) => {
    if (state.selectedIds.length > 1) {
      return "group";
    }
    return state.blocksById[state.selectedIds[0]]?.type ?? "canvas";
  });
  const [suggestion, prompt] = inspectorPrompts[selectedKind];
  const [activityOpen, setActivityOpen] = React.useState(false);
  const promptRef = React.useRef<HTMLTextAreaElement>(null);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
  const [mode, setMode] = useEditorStore(useShallow((state) => [state.canvas.mode, state.setMode]));
  const setPendingImageData = useEditorStore((state) => state.setPendingImageData);
  const [handleUndo, handleRedo, undoCount, redoCount] = useEditorStore(
    useShallow((state) => [
      state.handleUndo,
      state.handleRedo,
      state.history.undo.length,
      state.history.redo.length,
    ]),
  );
  const downloadImage = useEditorStore((state) => state.downloadImage);
  const selectedCount = useEditorStore((state) => state.selectedIds.length);
  const [preparing, setPreparing] = React.useState(false);
  const turn = React.useMemo(
    () =>
      createCanvasTurn(useEditorStore.getState, () =>
        toast.error("The canvas changed. Remaining assistant edits were skipped."),
      ),
    [],
  );
  React.useEffect(() => turn.finish, [turn]);

  // AI Prompt state
  const [input, setInput] = React.useState("");
  const [showApiKeyModal, setShowApiKeyModal] = React.useState(false);
  const [apiKey, , removeApiKey] = useLocalStorage(GATEWAY_API_KEY_STORAGE_KEY, "");

  const stream = React.useMemo(() => createToolStream(), []);
  const agent = useEveAgent({
    headers: resolveAuthHeaders,
    onFinish: turn.finish,
    onError: (error) => {
      turn.finish();
      if (isAuthError(error)) {
        removeApiKey();
        toast.error("Invalid API key. Please enter a valid Vercel AI Gateway API key.");
        setShowApiKeyModal(true);
      } else {
        toast.error(error.message || "Failed to generate block");
      }
    },
    onEvent: (event) =>
      stream(event, (action) =>
        turn.apply(() =>
          applyAgentEvent(action, (command) => {
            const issue = applyCanvasCommand(useEditorStore.getState(), command, {
              setTheme,
              copyJson: () =>
                toast("Copy the canvas as JSON?", {
                  action: { label: "Copy", onClick: copyCanvasJson },
                }),
              importImage: () =>
                toast("Choose an image to place on the canvas.", {
                  action: { label: "Choose", onClick: () => imageInputRef.current?.click() },
                }),
            });
            if (issue) {
              toast.error(issue);
            }
          }),
        ),
      ),
  });
  const { status, error } = agent;

  const isLoading = preparing || status !== "idle";
  const showKeyNotice = error !== undefined && isAuthError(error);
  const needsKey = !apiKey && process.env.NODE_ENV !== "development";
  const handleSubmit = React.useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = input.trim();
      if (!trimmed || isLoading) {
        return;
      }
      if (needsKey) {
        setShowApiKeyModal(true);
        return;
      }

      const snapshot = turn.begin();
      if (!snapshot) {
        return;
      }
      setPreparing(true);
      try {
        const { canvas, clipboard, stage, selectedIds } = snapshot;
        const blocks = selectOrderedBlocks(snapshot);
        let selectionBounds: SelectionBounds | null = null;
        if (selectedIds.length > 0) {
          const boundsWithPadding = calculateSelectedBlocksBounds(blocks, selectedIds);
          if (boundsWithPadding) {
            selectionBounds = {
              height: boundsWithPadding.height - EXPORT_PADDING * 2,
              width: boundsWithPadding.width - EXPORT_PADDING * 2,
              x: boundsWithPadding.x + EXPORT_PADDING,
              y: boundsWithPadding.y + EXPORT_PADDING,
            };
          }
        }
        // PNG snapshot of the canvas (or just the selection) — the model's
        // visual context. Capture failures degrade to a text-only turn.
        let canvasImage: string | null = null;
        try {
          canvasImage = await captureSelectedBlocksAsImage(stage, blocks, selectedIds);
        } catch {
          canvasImage = null;
        }

        const message: MessageContent = canvasImage
          ? [
              { text: trimmed, type: "text" },
              { data: canvasImage, filename: "canvas.png", mediaType: "image/png", type: "file" },
            ]
          : trimmed;

        if (turn.matches()) {
          await agent.send(message, {
            clientContext: buildCanvasContext({
              background: canvas.background,
              view: {
                zoom: canvas.zoom,
                position: canvas.stagePosition,
                mode: canvas.mode,
                clipboardCount: clipboard?.length ?? 0,
                theme: resolvedTheme ?? "system",
              },
              blocks,
              canvasSize: canvas.size,
              selectedIds,
              selectionBounds,
            }),
          });
          setInput("");
        }
      } catch {
        turn.finish();
        // Eve reports delivery failures via onError.
      }
      setPreparing(false);
    },
    [input, isLoading, needsKey, agent, resolvedTheme, turn],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  React.useEffect(() => {
    const toggleTools = (event: KeyboardEvent) => {
      if (event.key === "Tab" && event.shiftKey && event.target === document.body) {
        event.preventDefault();
        setActivityOpen((visible) => !visible);
      }
    };
    window.addEventListener("keydown", toggleTools);
    return () => window.removeEventListener("keydown", toggleTools);
  }, []);

  return (
    <>
      {inspector &&
        createPortal(
          <Button
            className="h-9 w-full justify-start gap-2 rounded-xl bg-agent-soft text-agent hover:bg-agent/15 hover:text-agent"
            title={prompt}
            variant="ghost"
            disabled={isLoading}
            onClick={() => {
              setActivityOpen(true);
              setInput(prompt);
            }}
          >
            <Sparkles size={14} />
            {suggestion}
          </Button>,
          inspector,
        )}
      <div
        className={cn(
          "fixed bottom-4 left-1/2 z-30 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl border bg-background shadow-lg shadow-black/10",
          activityOpen ? "w-xl" : "w-max max-sm:w-full",
        )}
      >
        {activityOpen && (
          <div className="max-h-[42dvh] overflow-y-auto">
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <Sparkles className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-medium">Assistant</h2>
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Close assistant"
                onClick={() => setActivityOpen(false)}
              >
                <XIcon />
              </Button>
            </div>
            <CanvasActions
              count={selectedCount}
              onPrompt={(value) => {
                setInput(value);
                promptRef.current?.focus();
              }}
              onUndo={handleUndo}
              hasUndo={undoCount > 0}
              busy={isLoading}
              onStop={() => {
                turn.finish();
                if (status === "idle") {
                  return;
                }
                void agent.cancel().catch(() => toast.error("Unable to stop this request."));
              }}
            />
            <ToolActivity messages={agent.messages} loading={isLoading} />
          </div>
        )}
        <div
          className={cn(
            "grid grid-cols-5 items-center justify-items-center gap-1 p-1.5 sm:flex sm:justify-center",
            activityOpen && "border-b",
          )}
        >
          <Button
            size="sm"
            variant={activityOpen ? "secondary" : "default"}
            aria-label="Ask AI"
            aria-expanded={activityOpen}
            className="col-span-5 max-sm:w-full"
            onClick={() => setActivityOpen(!activityOpen)}
          >
            {isLoading ? <Loader2 className="animate-spin" /> : <Sparkles />} Ask AI
          </Button>
          <Separator orientation="vertical" className="hidden h-7! sm:block" />
          <CustomTooltip content="Select" hotkey="V">
            <Button
              aria-label="Select"
              variant="ghost"
              size="icon"
              onClick={() => setMode("select")}
              aria-pressed={mode === "select"}
              className="aria-pressed:bg-muted"
            >
              <CursorArrowIcon />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Move" hotkey="Space">
            <Button
              aria-label="Move"
              variant="ghost"
              size="icon"
              onClick={() => setMode("move")}
              aria-pressed={mode === "move"}
              className="aria-pressed:bg-muted"
            >
              <HandIcon />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Add Text" hotkey="T">
            <Button
              aria-label="Add Text"
              variant="ghost"
              size="icon"
              onClick={() => setMode("text")}
              aria-pressed={mode === "text"}
              className="aria-pressed:bg-muted"
            >
              <BlockIcon type="text" />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Add Image">
            <Button
              aria-label="Add Image"
              variant="ghost"
              size="icon"
              onClick={() => {
                if (imageInputRef.current) {
                  imageInputRef.current.click();
                }
              }}
              aria-pressed={mode === "image"}
              className="aria-pressed:bg-muted"
            >
              <BlockIcon type="image" />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Add Frame" hotkey="F">
            <Button
              aria-label="Add Frame"
              variant="ghost"
              size="icon"
              onClick={() => setMode("frame")}
              aria-pressed={mode === "frame"}
              className="aria-pressed:bg-muted"
            >
              <BlockIcon type="frame" />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Add Arrow" hotkey="A">
            <Button
              aria-label="Add Arrow"
              variant="ghost"
              size="icon"
              onClick={() => setMode("arrow")}
              aria-pressed={mode === "arrow"}
              className="aria-pressed:bg-muted"
            >
              <BlockIcon type="arrow" />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Draw" hotkey="D">
            <Button
              aria-label="Draw"
              variant="ghost"
              size="icon"
              onClick={() => setMode("draw")}
              aria-pressed={mode === "draw"}
              className="aria-pressed:bg-muted"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </CustomTooltip>
          <Separator orientation="vertical" className="h-7! my-auto hidden sm:block" />
          <CustomTooltip content="Undo" hotkey="⌘Z">
            <Button
              aria-label="Undo"
              variant="ghost"
              size="icon"
              onClick={handleUndo}
              disabled={undoCount === 0}
            >
              <Undo />
            </Button>
          </CustomTooltip>
          <CustomTooltip content="Redo" hotkey="⌘⇧Z">
            <Button
              aria-label="Redo"
              variant="ghost"
              size="icon"
              onClick={handleRedo}
              disabled={redoCount === 0}
            >
              <Redo />
            </Button>
          </CustomTooltip>
          <Separator orientation="vertical" className="h-7! my-auto hidden sm:block" />
          <DropdownMenu>
            <CustomTooltip content="Export">
              <DropdownMenuTrigger
                render={
                  <Button aria-label="Export" size="icon" variant="ghost">
                    <Download className="h-4 w-4" />
                  </Button>
                }
              />
            </CustomTooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() => {
                  void downloadImage();
                }}
              >
                <ImageDown className="mr-2 h-4 w-4" />
                Export as image
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  void copyCanvasJson();
                }}
              >
                <ClipboardCopy className="mr-2 h-4 w-4" />
                Copy as JSON
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {activityOpen && (
          <form onSubmit={handleSubmit} className="p-2">
            {showKeyNotice && (
              <div className="mb-2 max-w-[360px] rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                The assistant needs a Vercel AI Gateway key —{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setShowApiKeyModal(true)}
                >
                  add yours
                </button>{" "}
                or set <code className="font-mono">AI_GATEWAY_API_KEY</code> on the server.
              </div>
            )}
            <InputGroup className="min-h-11 rounded-xl border-transparent bg-muted/60 px-1 shadow-none">
              <InputGroupTextarea
                ref={promptRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  selectedCount
                    ? "Describe changes to the selection..."
                    : "Describe what you want to create..."
                }
                aria-label="Canvas prompt"
                disabled={isLoading}
                rows={1}
                className="min-h-9 max-h-28 overflow-y-auto px-1 text-foreground"
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-sm"
                  aria-label="Set API key"
                  onClick={() => setShowApiKeyModal(true)}
                >
                  <KeyIcon />
                </InputGroupButton>
                <InputGroupButton
                  size="icon-sm"
                  variant="default"
                  type="submit"
                  aria-label="Send prompt"
                  disabled={!input.trim() || isLoading}
                >
                  {isLoading ? <Loader2 className="animate-spin" /> : <ArrowUp />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        )}
      </div>
      <input
        type="file"
        accept="image/*"
        className="hidden"
        ref={imageInputRef}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const reader = new FileReader();
            reader.addEventListener("load", () => {
              // readAsDataURL always yields a string result
              const dataUrl = z.string().safeParse(reader.result);
              if (!dataUrl.success) {
                return;
              }
              const img = new Image();
              img.addEventListener("load", () => {
                setPendingImageData({
                  height: img.height,
                  url: img.src,
                  width: img.width,
                });
                setMode("image");
              });
              img.src = dataUrl.data;
            });
            reader.readAsDataURL(file);
            // reset input value
            e.target.value = "";
          }
        }}
      />
      <ApiKeyDialog open={showApiKeyModal} onOpenChange={setShowApiKeyModal} />
    </>
  );
};

export default EditorBottomToolbar;
