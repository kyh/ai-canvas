import { z } from "zod";
import { defineTool } from "eve/tools";
import { actionSchema } from "../../src/lib/workspace-action";

export default defineTool({
  description:
    "Apply one canvas command. Edit layers, style text, draw paths or arrows, change selection, arrange layers, copy and paste, operate the viewport and editor, undo or redo, import an image or export the design. Use exact layer ids.",
  // OpenAI supports anyOf for nested alternatives. Keep the indexed union for client parsing.
  inputSchema: z.object({ command: z.union(actionSchema.options) }),
  outputSchema: actionSchema,
  execute: ({ command }) => command,
  toModelOutput: (output) => ({
    type: "text",
    value:
      output.action === "import_image" || output.action === "copy_json"
        ? "Requested. The user must click the prompt to continue."
        : "Sent the command to the editor.",
  }),
});
