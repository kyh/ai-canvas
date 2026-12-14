import type { EveMessage, EveMessagePart } from "eve/react";
import { Check, Loader2, X } from "lucide-react";

const labels = new Map([
  ["edit_canvas", "Edit canvas"],
  ["generate_text_block", "Add text"],
  ["generate_image_block", "Generate image"],
  ["generate_frame_block", "Draw frame"],
  ["build_html_block", "Build HTML"],
  ["update_html_block", "Edit HTML"],
  ["web_fetch", "Read page"],
  ["web_search", "Search web"],
  ["bash", "Run command"],
  ["read_file", "Read file"],
  ["write_file", "Write file"],
]);

type ToolPart = Extract<EveMessagePart, { type: "tool" }>;

const ToolStep = ({ part, loading }: { part: ToolPart; loading: boolean }) => {
  const done = part.state === "completed";
  const failed = !done && (!loading || part.state === "failed" || part.state === "rejected");
  return (
    <span
      title={part.name}
      className="flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-xs"
    >
      {done && <Check className="size-3 text-success" aria-label="Completed" />}
      {failed && <X className="size-3 text-destructive" aria-label="Failed" />}
      {!done && !failed && <Loader2 className="size-3 animate-spin" aria-label="Running" />}
      {labels.get(part.name) ?? part.name}
    </span>
  );
};

export const ToolActivity = ({
  messages,
  loading,
}: {
  messages: readonly EveMessage[];
  loading: boolean;
}) => {
  const start = messages.findLastIndex((message) => message.role === "user");
  const parts = messages.slice(start + 1).flatMap((message) => message.parts);
  const tools = parts.filter((part) => part.type === "tool");
  const reply = parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join(" ");
  if (!loading && !tools.length && !reply) {
    return null;
  }
  return (
    <output className="block max-h-28 space-y-2 overflow-y-auto border-b p-3">
      {tools.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tools.map((part) => (
            <ToolStep key={part.callId} part={part} loading={loading} />
          ))}
        </div>
      )}
      {loading && !tools.length && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" />
          Thinking…
        </p>
      )}
      {reply && <p className="text-sm wrap-anywhere">{reply}</p>}
    </output>
  );
};
