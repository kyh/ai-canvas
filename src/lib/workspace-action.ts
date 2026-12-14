import { z } from "zod";

import {
  blockBaseSchema,
  fontSchema,
  imageBlockSchema,
  textAlignSchema,
  textDecorationSchema,
  textTransformSchema,
} from "./schema";

const point = z.object({ x: z.number(), y: z.number() });
const dimension = z.number().positive().max(8192);
const path = z
  .array(z.number())
  .min(4)
  .max(4096)
  .refine((points) => points.length % 2 === 0, "Expected pairs of x, y coordinates");

const layerPatch = z
  .strictObject({
    ...point.shape,
    width: dimension,
    height: dimension,
    rotation: z.number(),
    opacity: z.number().min(0).max(100),
    label: z.string().trim().min(1),
    visible: z.boolean(),
    locked: z.boolean(),
    background: z.string(),
    border: blockBaseSchema.shape.border,
    shadow: blockBaseSchema.shape.shadow,
    flip: blockBaseSchema.shape.flip,
    radius: blockBaseSchema.shape.radius,
    text: z.string(),
    font: fontSchema.partial(),
    fontSize: z.number().positive().max(2048),
    color: z.string(),
    letterSpacing: z.number(),
    lineHeight: z.number().positive(),
    textAlign: textAlignSchema,
    textDecoration: textDecorationSchema,
    textTransform: textTransformSchema,
    fit: imageBlockSchema.shape.fit.unwrap().removeDefault(),
    position: imageBlockSchema.shape.position.unwrap().removeDefault(),
    points: path,
    stroke: z.string(),
    fill: z.string(),
    strokeWidth: z.number().nonnegative(),
    pointerLength: z.number().positive(),
    pointerWidth: z.number().positive(),
    tension: z.number().min(0).max(1),
  })
  .partial()
  .refine((values) => Object.keys(values).length > 0);

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;

export const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resize"), width: dimension, height: dimension }),
  z.object({ action: z.literal("background"), color: z.string().nullable() }),
  z.object({
    action: z.enum([
      "undo",
      "redo",
      "export",
      "center",
      "copy_json",
      "import_image",
      "select_all",
      "deselect",
    ]),
  }),
  z.object({ action: z.literal("theme"), theme: z.enum(["dark", "light", "system"]) }),
  z.object({
    action: z.literal("mode"),
    mode: z.enum(["select", "move", "draw", "arrow", "frame", "text"]),
  }),
  z.object({ action: z.literal("zoom"), zoom: z.number().min(MIN_ZOOM).max(MAX_ZOOM) }),
  z.object({ action: z.literal("pan"), position: point }),
  z.object({ action: z.literal("paste"), position: point.optional() }),
  z.object({
    action: z.literal("arrow"),
    from: point,
    to: point,
    stroke: z.string().optional(),
    strokeWidth: z.number().positive().optional(),
  }),
  z.object({
    action: z.literal("draw"),
    points: path,
    stroke: z.string().optional(),
    strokeWidth: z.number().positive().optional(),
  }),
  z.object({
    action: z.enum([
      "duplicate",
      "delete",
      "front",
      "back",
      "forward",
      "backward",
      "select",
      "copy",
      "hide",
      "show",
    ]),
    ids: z.array(z.string().min(1)).min(1),
  }),
  z.object({ action: z.literal("edit"), id: z.string().min(1), patch: layerPatch }),
]);
export type WorkspaceAction = z.infer<typeof actionSchema>;
