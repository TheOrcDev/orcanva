import { z } from "zod";

import { trimLegacyMockup } from "@/lib/mockups/device-box";

// 2: designs have pages (plan 10). The elements and each page's document
// are as in 1, so 1 upgrades as it is (lib/document/migrate.ts).
// 3: mockup elements. Nothing else changed, so 2 upgrades as it is; a
// design's version says whether code from before mockups may still edit it
// (PADDED_MOCKUPS_VERSION in lib/document/pages.ts).
// 4: mockup boxes now describe visible art. A row carries its own marker
// because a design can have both padded and tight boxes.
export const DOCUMENT_VERSION = 4;
export const MIN_CANVAS_SIZE = 16;
export const MAX_CANVAS_SIZE = 4096;
// Per design, across all its pages
export const MAX_ELEMENTS = 500;
// Pages per design (Instagram carousels allow 20)
export const MAX_PAGES = 30;

// A page's id: the design's own id for its first page, a fresh one for
// every page added after
export const pageIdSchema = z.string().min(1).max(64);

// The id of a page being made. The app only makes UUIDs, and the design's
// own id is one too, so new pages keep to letters, digits, "_" and "-":
// characters JS and Postgres (COLLATE "C") sort the same way, so both agree
// which page is first. Pages already stored keep whatever id they have, so
// pageIdSchema still takes any id where a request names an existing page.
export const NEW_PAGE_ID = /^[\w-]{1,64}$/u;
export const newPageIdSchema = z.string().regex(NEW_PAGE_ID);

const color = z.string().min(1).max(64);
const canvasSize = z.number().int().min(MIN_CANVAS_SIZE).max(MAX_CANVAS_SIZE);
const length = z.number().positive().max(100_000);
const em = z.number().min(-10).max(10);

const solidBackgroundSchema = z.object({
  color,
  type: z.literal("solid"),
});

export const gradientStopSchema = z.object({
  color,
  offset: z.number().min(0).max(1),
});

const linearBackgroundSchema = z.object({
  angle: z.number().min(0).max(360),
  stops: z.array(gradientStopSchema).min(2).max(8),
  type: z.literal("linear"),
});

export const backgroundSchema = z.discriminatedUnion("type", [
  solidBackgroundSchema,
  linearBackgroundSchema,
]);

// Every element is a box anchored at its top-left corner, rotated around it
const baseElement = {
  // Elements sharing a group id select, move and arrange together. Saved
  // before groups existed means ungrouped.
  groupId: z.string().min(1).max(64).nullable().default(null),
  id: z.string().min(1).max(64),
  locked: z.boolean(),
  name: z.string().max(120),
  opacity: z.number().min(0).max(1),
  rotation: z.number(),
  visible: z.boolean(),
  x: z.number(),
  y: z.number(),
};

// Slider units. Defaults let older rows parse and new sliders arrive later
// without a document migration.
const bipolar = z.number().min(-100).max(100).default(0);
const unipolar = z.number().min(0).max(100).default(0);

export const imageAdjustmentsSchema = z.object({
  blur: unipolar,
  brightness: bipolar,
  contrast: bipolar,
  fade: unipolar,
  grain: unipolar,
  highlights: bipolar,
  saturation: bipolar,
  shadows: bipolar,
  sharpen: unipolar,
  tint: bipolar,
  vignette: unipolar,
  warmth: bipolar,
});

// Rendered on the fly, never baked into the asset. The preset is a plain
// string so a client that doesn't know a newer preset still keeps the image.
export const imageFilterSchema = z.object({
  adjust: imageAdjustmentsSchema,
  preset: z.string().min(1).max(32).nullable(),
  strength: z.number().min(0).max(100),
});

const fraction = z.number().min(0).max(1);

// The part of the photo that shows, as fractions of its width and height.
// Fractions survive swapping in a background-removed cutout and apply to a
// filtered copy of any size.
export const imageCropSchema = z
  .object({
    height: fraction.positive(),
    width: fraction.positive(),
    x: fraction,
    y: fraction,
  })
  .refine(
    (crop) =>
      crop.x + crop.width <= 1 + 1e-6 && crop.y + crop.height <= 1 + 1e-6,
    { message: "Crop must stay inside the photo" }
  );

// Effects drawn around what a photo shows (its cut-out edge, crop and
// shape). Sizes are page px: a photo has no font size, and its own lengths
// change when it's cropped. Transforms that scale the photo scale them too.
export const MAX_PHOTO_EFFECT_SIZE = 2000;
export const MAX_PHOTO_EFFECT_OFFSET = 4000;
const effectSize = z.number().min(0).max(MAX_PHOTO_EFFECT_SIZE);
const effectOffset = z
  .number()
  .min(-MAX_PHOTO_EFFECT_OFFSET)
  .max(MAX_PHOTO_EFFECT_OFFSET);

export const photoOutlineSchema = z.object({ color, width: effectSize });

export const photoGlowSchema = z.object({ color, size: effectSize });

export const photoShadowSchema = z.object({
  blur: effectSize,
  color,
  offsetX: effectOffset,
  offsetY: effectOffset,
});

// Three top-level fields, like text's stroke and shadow, so a tab that
// doesn't know one keeps it (keepUnknownFields only sees top-level keys).
// null = off; photos saved before effects existed have none.
const photoEffectFields = {
  glow: photoGlowSchema.nullable().default(null),
  outline: photoOutlineSchema.nullable().default(null),
  shadow: photoShadowSchema.nullable().default(null),
};

export const imageElementSchema = z.object({
  ...baseElement,
  ...photoEffectFields,
  assetId: z.uuid(),
  cornerRadius: z.number().min(0),
  // null = the whole photo; images saved before cropping have no field
  crop: imageCropSchema.nullable().default(null),
  // null = untouched; images saved before filters existed have no field
  filter: imageFilterSchema.nullable().default(null),
  flipX: z.boolean(),
  flipY: z.boolean(),
  height: length,
  type: z.literal("image"),
  width: length,
});

// A shape a photo fills, cropped to cover it. Empty frames wait for a photo
// to be dropped on them. Same photo fields as images, so they share the
// drawing, cropping and filters. The shape id is a plain string so a client
// that doesn't know a newer shape still keeps the frame (it draws a square).
export const frameElementSchema = z.object({
  ...baseElement,
  ...photoEffectFields,
  assetId: z.uuid().nullable(),
  crop: imageCropSchema.nullable().default(null),
  filter: imageFilterSchema.nullable().default(null),
  flipX: z.boolean(),
  flipY: z.boolean(),
  height: length,
  shape: z.string().min(1).max(32),
  type: z.literal("frame"),
  width: length,
});

// A device (phone, laptop) showing a picture on its screen, drawn live from
// the mockup catalog. The box keeps the device art's aspect. The device id
// is a plain string so a client that doesn't know a newer device still
// keeps the element (it draws a placeholder).
export const mockupElementSchema = z.object({
  ...baseElement,
  ...photoEffectFields,
  // The picture on the screen; null = empty
  assetId: z.uuid().nullable(),
  // The part of the picture on the screen; null = cover fit
  crop: imageCropSchema.nullable().default(null),
  deviceId: z.string().min(1).max(64),
  height: length,
  // Comments on migrated elements stay in their original coordinate system.
  legacyAnchorDeviceId: z.string().min(1).max(64).optional(),
  // Older rows describe the whole padded layer, even when stretched.
  tightBox: z.literal(true).optional(),
  type: z.literal("mockup"),
  width: length,
});

// Effect sizes are stored in em (relative to fontSize) so scaling keeps the look
export const textStrokeSchema = z.object({
  color,
  widthEm: z.number().min(0).max(1),
});

export const textShadowSchema = z.object({
  blurEm: z.number().min(0).max(2),
  color,
  offsetXEm: em,
  offsetYEm: em,
});

export const textHighlightSchema = z.object({
  color,
  paddingEm: z.number().min(0).max(2),
  radiusEm: z.number().min(0).max(2),
});

// A text's fill as a gradient across its box (like a page background)
export const textGradientSchema = z.object({
  angle: z.number().min(0).max(360),
  stops: z.array(gradientStopSchema).min(2).max(8),
});

// One Canva-style effect (hollow, splice, echo, glitch, neon, lift). The
// kind is a plain string so a client that doesn't know a newer one still
// keeps the text (it draws it plainly).
export const textEffectSchema = z.object({
  angle: z.number().min(0).max(360),
  color,
  intensity: z.number().min(0).max(100),
  kind: z.string().min(1).max(32),
  offsetEm: z.number().min(0).max(1),
});

// A style on part of a text: characters [start, end) of `text`. Set keys
// override the text's own; sizes are relative to its font size, so scaling
// the box still only changes `fontSize`.
export const textMarkSchema = z
  .object({
    end: z.number().int().min(1).max(5000),
    fill: color.optional(),
    fontId: z.string().min(1).max(64).optional(),
    italic: z.boolean().optional(),
    sizeEm: z.number().min(0.1).max(10).optional(),
    start: z.number().int().min(0).max(5000),
    strike: z.boolean().optional(),
    underline: z.boolean().optional(),
    weight: z.number().int().min(100).max(900).optional(),
  })
  .refine((mark) => mark.end > mark.start, {
    message: "A mark covers at least one character",
  });

export const textAlignSchema = z.enum(["left", "center", "right"]);

export const textElementSchema = z.object({
  ...baseElement,
  align: textAlignSchema,
  // Width follows the longest line until a side handle sets a wrap box.
  // Text saved before this is a wrap box.
  autoWidth: z.boolean().default(false),
  // Bends the text along a circle, -100 (smile) to 100 (rainbow); 0 is
  // straight, as is all text saved before curving
  curve: z.number().min(-100).max(100).default(0),
  // Text saved before effects has none
  effect: textEffectSchema.nullable().default(null),
  fill: color,
  // Replaces the fill when set; text saved before gradients has none
  fillGradient: textGradientSchema.nullable().default(null),
  fontId: z.string().min(1).max(64),
  fontSize: z.number().min(1).max(4000),
  highlight: textHighlightSchema.nullable(),
  italic: z.boolean(),
  letterSpacingEm: z.number().min(-0.5).max(2),
  lineHeight: z.number().min(0.5).max(4),
  // Styles on parts of the text; text saved before has none
  marks: z.array(textMarkSchema).max(500).default([]),
  shadow: textShadowSchema.nullable(),
  strike: z.boolean().default(false),
  stroke: textStrokeSchema.nullable(),
  text: z.string().max(5000),
  type: z.literal("text"),
  underline: z.boolean().default(false),
  uppercase: z.boolean(),
  weight: z.number().int().min(100).max(900),
  width: length,
});

const boxShapeFields = {
  ...baseElement,
  cornerRadius: z.number().min(0),
  // null = no fill (a hole); a colour string paints the interior
  fill: color.nullable(),
  height: length,
  stroke: color,
  strokeWidth: z.number().min(0).max(500),
  width: length,
};

export const rectElementSchema = z.object({
  ...boxShapeFields,
  type: z.literal("rect"),
});

export const ellipseElementSchema = z.object({
  ...boxShapeFields,
  type: z.literal("ellipse"),
});

// Lines never rotate: geometry lives in points relative to x/y
const lineFields = {
  ...baseElement,
  points: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  stroke: color,
  strokeWidth: z.number().positive().max(500),
};

export const lineElementSchema = z.object({
  ...lineFields,
  type: z.literal("line"),
});

const arrowElementSchema = z.object({
  ...lineFields,
  type: z.literal("arrow"),
});

// Icons, emoji and stickers carry their own vector art, so they draw (and
// export) without loading anything, and copy across designs. Paint is an
// index into the element's palette, so each colour changes in one place;
// null, or an index past the palette's end, paints nothing.
export const MAX_GRAPHIC_PATH_LENGTH = 16_000;
const GRAPHIC_PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/u;
const paletteIndex = z.number().int().min(0).max(15).nullable();

// Loose, so nested fields from newer code survive an older tab's edit
export const graphicLayerSchema = z.looseObject({
  d: z
    .string()
    .min(1)
    .max(MAX_GRAPHIC_PATH_LENGTH)
    .regex(GRAPHIC_PATH_DATA, "Path data only"),
  fill: paletteIndex,
  fillRule: z.enum(["nonzero", "evenodd"]).default("nonzero"),
  lineCap: z.enum(["butt", "round", "square"]).default("butt"),
  lineJoin: z.enum(["miter", "round", "bevel"]).default("miter"),
  opacity: z.number().min(0).max(1).default(1),
  stroke: paletteIndex.default(null),
  // In viewBox units, times the element's strokeScale
  strokeWidth: z.number().min(0).max(1000).default(0),
});

// A die-cut border around the whole graphic; its width is a share of the
// art's shorter side, so it grows with the graphic
export const MAX_GRAPHIC_OUTLINE = 0.25;
export const graphicOutlineSchema = z.looseObject({
  color,
  width: z.number().min(0).max(MAX_GRAPHIC_OUTLINE),
});

export const MIN_STROKE_SCALE = 0.25;
export const MAX_STROKE_SCALE = 4;

export const graphicElementSchema = z.object({
  ...baseElement,
  flipX: z.boolean(),
  flipY: z.boolean(),
  height: length,
  // icon | emoji | sticker; a plain string, like frame shapes
  kind: z.string().min(1).max(16),
  layers: z.array(graphicLayerSchema).min(1).max(200),
  outline: graphicOutlineSchema.nullable().default(null),
  palette: z.array(color).min(1).max(16),
  // Where the art came from ("tabler:flame"), so Reset colours can find its
  // own palette; null for art with no catalog entry
  source: z.string().max(96).nullable(),
  // Line weight: multiplies every layer's strokeWidth
  strokeScale: z
    .number()
    .min(MIN_STROKE_SCALE)
    .max(MAX_STROKE_SCALE)
    .default(1),
  type: z.literal("graphic"),
  viewBox: z.tuple([z.number(), z.number(), length, length]),
  width: length,
});

// Tables: a grid of cells sized by shares of the table's box, so resizing
// the box resizes every column and row with it. Rows grow to fit their text
// (the editor measures it), so a stored share is a row's smallest height.
export const MAX_TABLE_ROWS = 30;
export const MAX_TABLE_COLUMNS = 12;
export const MAX_TABLE_CELL_TEXT = 500;
// A column's or row's share; only its ratio to the others counts
const tableTrack = z.number().positive().max(1_000_000);

// One cell's text and the styles it sets for itself (unset = the table's).
// Loose, so fields from newer code survive an older tab's edit.
export const tableCellSchema = z.looseObject({
  align: textAlignSchema.optional(),
  color: color.optional(),
  fill: color.nullable().optional(),
  italic: z.boolean().optional(),
  text: z.string().max(MAX_TABLE_CELL_TEXT),
  weight: z.number().int().min(100).max(900).optional(),
});

// Which lines the grid draws. Plain strings, like frame shapes: a client
// that doesn't know a newer one still keeps the table (it draws "all").
export const TABLE_BORDER_STYLES = [
  "all",
  "outer",
  "inner",
  "horizontal",
  "none",
] as const;
export const TABLE_VERTICAL_ALIGNS = ["top", "middle", "bottom"] as const;

export const tableElementSchema = z
  .object({
    ...baseElement,
    // Text alignment in every cell that doesn't set its own
    align: textAlignSchema,
    borderColor: color,
    borderWidth: z.number().min(0).max(100),
    borders: z.string().min(1).max(16),
    // Rows of cells, top to bottom; each as long as `columns`
    cells: z.array(z.array(tableCellSchema)),
    // Text colour
    color,
    columns: z.array(tableTrack).min(1).max(MAX_TABLE_COLUMNS),
    // Every cell's background; null = see-through
    fill: color.nullable(),
    fontId: z.string().min(1).max(64),
    fontSize: z.number().min(1).max(4000),
    // The first row as a header: its own fill, colour and bold type
    header: z.boolean(),
    headerColor: color,
    headerFill: color.nullable(),
    height: length,
    italic: z.boolean(),
    lineHeight: z.number().min(0.5).max(4),
    // Room between a cell's edge and its text
    padding: z.number().min(0).max(1000),
    rows: z.array(tableTrack).min(1).max(MAX_TABLE_ROWS),
    // Every other body row's background (banded rows); null = none
    stripeFill: color.nullable(),
    type: z.literal("table"),
    verticalAlign: z.string().min(1).max(16),
    weight: z.number().int().min(100).max(900),
    width: length,
  })
  .refine(
    (table) =>
      table.cells.length === table.rows.length &&
      table.cells.every((row) => row.length === table.columns.length),
    { message: "A table has one cell per row and column" }
  );

export const elementSchema = z.discriminatedUnion("type", [
  imageElementSchema,
  frameElementSchema,
  textElementSchema,
  rectElementSchema,
  ellipseElementSchema,
  lineElementSchema,
  arrowElementSchema,
  graphicElementSchema,
  tableElementSchema,
  mockupElementSchema,
]);

export const designDocumentSchema = z.object({
  background: backgroundSchema,
  // Array order is z-order: first element is at the bottom
  elements: z.array(elementSchema).max(MAX_ELEMENTS),
  height: canvasSize,
  version: z.literal(DOCUMENT_VERSION),
  width: canvasSize,
});

export type Background = z.infer<typeof backgroundSchema>;
export type GradientStop = z.infer<typeof gradientStopSchema>;
export type ImageElement = z.infer<typeof imageElementSchema>;
export type ImageAdjustments = z.infer<typeof imageAdjustmentsSchema>;
export type ImageFilter = z.infer<typeof imageFilterSchema>;
export type ImageCrop = z.infer<typeof imageCropSchema>;
export type FrameElement = z.infer<typeof frameElementSchema>;
export type MockupElement = z.infer<typeof mockupElementSchema>;
// Elements that show a photo
export type PhotoElement = ImageElement | FrameElement;
export type EffectElement = PhotoElement | MockupElement;
export type PhotoEffects = Pick<PhotoElement, "glow" | "outline" | "shadow">;
export type TextElement = z.infer<typeof textElementSchema>;
export type TextAlign = z.infer<typeof textAlignSchema>;
export type TextStroke = z.infer<typeof textStrokeSchema>;
export type TextShadow = z.infer<typeof textShadowSchema>;
export type TextHighlight = z.infer<typeof textHighlightSchema>;
export type TextGradient = z.infer<typeof textGradientSchema>;
export type TextEffect = z.infer<typeof textEffectSchema>;
export type TextMark = z.infer<typeof textMarkSchema>;
export type RectElement = z.infer<typeof rectElementSchema>;
export type EllipseElement = z.infer<typeof ellipseElementSchema>;
export type LineElement = z.infer<typeof lineElementSchema>;
export type ArrowElement = z.infer<typeof arrowElementSchema>;
export type GraphicElement = z.infer<typeof graphicElementSchema>;
export type GraphicLayer = z.infer<typeof graphicLayerSchema>;
export type GraphicOutline = z.infer<typeof graphicOutlineSchema>;
export type TableElement = z.infer<typeof tableElementSchema>;
export type TableCell = z.infer<typeof tableCellSchema>;
export type TableBorderStyle = (typeof TABLE_BORDER_STYLES)[number];
export type TableVerticalAlign = (typeof TABLE_VERTICAL_ALIGNS)[number];
export type BoxShapeElement = RectElement | EllipseElement;
export type LinearElement = LineElement | ArrowElement;
export type DesignElement = z.infer<typeof elementSchema>;
export type ElementType = DesignElement["type"];
export type DesignDocument = z.infer<typeof designDocumentSchema>;

// The largest element a client may write, as JSON
export const MAX_ELEMENT_JSON_LENGTH = 64_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Puts back the top-level fields validation stripped. Editors stay open
// across deploys, so a tab loaded before a release must not erase what newer
// code wrote (a group, a crop, text styles) the moment it edits that element.
export const keepUnknownFields = (
  raw: unknown,
  element: DesignElement
): DesignElement =>
  isRecord(raw) ? ({ ...raw, ...element } as DesignElement) : element;

// Validates an element, keeping fields this version doesn't know
export const parseElement = (raw: unknown): DesignElement | null => {
  const parsed = elementSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const element = keepUnknownFields(raw, parsed.data);
  return element.type === "mockup" ? trimLegacyMockup(element) : element;
};
