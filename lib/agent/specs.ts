// Turns an agent's friendly element specs ("white Anton text at the top")
// into full Orcanva elements, built on the editor's own factories and
// validated by the document schema, so whatever an agent writes is
// something the editor can open. Shared by the MCP server (mcp/) and the
// editor's WebMCP tools. Pure: no database, no files, no DOM.
import { z } from "zod";

import {
  createBoxElement,
  createGraphicElement,
  createImageElement,
  createLinearElement,
  createTableElement,
  createTextElement,
} from "@/lib/document/factories";
import type { Size } from "@/lib/document/geometry";
import {
  MAX_TABLE_CELL_TEXT,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_BORDER_STYLES,
  elementSchema,
  keepUnknownFields,
} from "@/lib/document/schema";
import type {
  Background,
  DesignElement,
  TextElement,
} from "@/lib/document/schema";
import { findFont } from "@/lib/fonts/catalog";
import type { GraphicEntry } from "@/lib/graphics/entry";
import { sizeNewText } from "@/lib/text/fit";

// Where an element goes when the agent gives a keyword instead of x/y
export const PLACEMENTS = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;
type Placement = (typeof PLACEMENTS)[number];

// Keyword placements keep this share of the page's shorter side as margin
const PLACEMENT_MARGIN = 0.05;
// Average glyph width in em, for estimating how text wraps. Display fonts
// run narrower and body fonts wider; Konva measures the real thing.
const AVERAGE_GLYPH_EM = 0.55;

const color = z
  .string()
  .min(1)
  .max(64)
  .describe("CSS colour: #rrggbb, #rrggbbaa, rgb()/rgba() or a name");

const placement = {
  opacity: z.number().min(0).max(1).optional(),
  place: z
    .enum(PLACEMENTS)
    .optional()
    .describe(
      "Snap to a spot on the page (with a small margin) instead of giving x/y"
    ),
  rotation: z.number().optional().describe("Degrees, clockwise"),
  x: z.number().optional().describe("Left edge in page pixels"),
  y: z.number().optional().describe("Top edge in page pixels"),
};

const advanced = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(
    "Raw Orcanva element fields to set as-is (e.g. effect, curve, fillGradient, marks, outline, glow). Use get_design to see field names."
  );

export const textSpec = z.object({
  ...placement,
  advanced,
  align: z.enum(["left", "center", "right"]).optional(),
  color: color.optional().describe("Text fill. Default #111111"),
  font: z
    .string()
    .optional()
    .describe("Font id from list_fonts. Default anton"),
  fontSize: z
    .number()
    .min(1)
    .max(4000)
    .optional()
    .describe("Pixels. Default 14% of page height"),
  highlight: z
    .object({
      color,
      padding: z.number().min(0).max(2).optional(),
      paddingEm: z.number().min(0).max(2).optional(),
    })
    .optional()
    .describe("A coloured box behind the text; padding/paddingEm in em"),
  italic: z.boolean().optional(),
  letterSpacing: z.number().min(-0.5).max(2).optional().describe("In em"),
  lineHeight: z.number().min(0.5).max(4).optional(),
  name: z.string().max(120).optional(),
  outline: z
    .object({
      color,
      width: z.number().min(0).max(1).optional(),
      widthEm: z.number().min(0).max(1).optional(),
    })
    .optional()
    .describe("Stroke around letters; width/widthEm in em (0.05 is bold)"),
  shadow: z
    .object({
      blur: z.number().min(0).max(4000).optional(),
      blurEm: z.number().min(0).max(2).optional(),
      color: color.optional(),
      offsetX: z.number().min(-4000).max(4000).optional(),
      offsetXEm: z.number().min(-10).max(10).optional(),
      offsetY: z.number().min(-4000).max(4000).optional(),
      offsetYEm: z.number().min(-10).max(10).optional(),
    })
    .optional()
    .describe(
      "Drop shadow. blurEm/offsetXEm/offsetYEm are em (fraction of fontSize). blur/offsetX/offsetY are em while all of them fit the editor's ranges (blur 0–1, offsets ±0.5); if any is larger, all three are px, converted as em = px / fontSize like the editor"
    ),
  text: z.string().min(1).max(5000),
  type: z.literal("text"),
  uppercase: z.boolean().optional(),
  weight: z.number().int().min(100).max(900).optional(),
  width: z
    .number()
    .positive()
    .optional()
    .describe("Wrap width in pixels. Omit to hug the text"),
});

const boxSpec = z.object({
  ...placement,
  advanced,
  cornerRadius: z.number().min(0).optional(),
  fill: color
    .nullable()
    .optional()
    .describe("Fill colour. Omit for the default red; null for no fill"),
  height: z.number().positive().optional(),
  name: z.string().max(120).optional(),
  stroke: color.optional(),
  strokeWidth: z.number().min(0).max(500).optional(),
  type: z.enum(["rect", "ellipse"]),
  width: z.number().positive().optional(),
});

const lineSpec = z.object({
  advanced,
  color: color.optional(),
  name: z.string().max(120).optional(),
  opacity: z.number().min(0).max(1).optional(),
  strokeWidth: z.number().positive().max(500).optional(),
  type: z.enum(["line", "arrow"]),
  x1: z.number(),
  x2: z.number(),
  y1: z.number(),
  y2: z.number(),
});

const graphicSpec = z.object({
  ...placement,
  advanced,
  colors: z
    .array(color)
    .max(16)
    .optional()
    .describe("Replace the graphic's palette, in order"),
  graphic: z
    .string()
    .min(1)
    .describe(
      "A graphic id from search_graphics (e.g. tabler:flame), or words to search for and take the best match"
    ),
  name: z.string().max(120).optional(),
  size: z
    .number()
    .positive()
    .optional()
    .describe("Longer side in pixels. Default a quarter of the page"),
  type: z.literal("graphic"),
});

const imageSpec = z.object({
  ...placement,
  advanced,
  cornerRadius: z.number().min(0).optional(),
  height: z.number().positive().optional(),
  name: z.string().max(120).optional(),
  source: z
    .string()
    .min(1)
    .describe(
      "An http(s) URL of a PNG/JPG/WebP/GIF (the local MCP server also takes an absolute file path)"
    ),
  type: z.literal("image"),
  width: z
    .number()
    .positive()
    .optional()
    .describe("Give width or height; the other keeps the photo's aspect"),
});

export const tableSpec = z.object({
  ...placement,
  advanced,
  align: z.enum(["left", "center", "right"]).optional(),
  borderColor: color.optional(),
  borderWidth: z.number().min(0).max(100).optional(),
  borders: z
    .enum(TABLE_BORDER_STYLES)
    .optional()
    .describe(
      "Which grid lines show: all, outer, inner, horizontal (between rows) or none. Default all"
    ),
  color: color.optional().describe("Text colour. Default #111111"),
  columnWidths: z
    .array(z.number().positive())
    .max(MAX_TABLE_COLUMNS)
    .optional()
    .describe(
      "Relative column widths (e.g. [2, 1, 1]); the table's width is shared by them. Default even"
    ),
  fill: color
    .nullable()
    .optional()
    .describe("Every cell's background; null for none. Default white"),
  font: z
    .string()
    .optional()
    .describe("Font id from list_fonts. Default inter"),
  fontSize: z
    .number()
    .min(1)
    .max(4000)
    .optional()
    .describe("Pixels. Default 3% of the page's shorter side"),
  header: z
    .boolean()
    .optional()
    .describe(
      "Style the first row as a header (bold, its own fill). Default true"
    ),
  headerColor: color.optional(),
  headerFill: color.nullable().optional(),
  name: z.string().max(120).optional(),
  rows: z
    .array(z.array(z.string().max(MAX_TABLE_CELL_TEXT)).max(MAX_TABLE_COLUMNS))
    .min(1)
    .max(MAX_TABLE_ROWS)
    .describe(
      "Cell text, row by row from the top (the first row is the header). Shorter rows are padded with empty cells."
    ),
  stripeFill: color
    .nullable()
    .optional()
    .describe("Background of every other body row (banded rows)"),
  type: z.literal("table"),
  width: z
    .number()
    .positive()
    .optional()
    .describe("Pixels. Default 70% of the page. Rows grow to fit their text"),
});

export const elementSpec = z.discriminatedUnion("type", [
  textSpec,
  boxSpec,
  lineSpec,
  graphicSpec,
  imageSpec,
  tableSpec,
]);
export type ElementSpec = z.infer<typeof elementSpec>;
export type TextSpec = z.infer<typeof textSpec>;
type BoxSpec = z.infer<typeof boxSpec>;
type LineSpec = z.infer<typeof lineSpec>;
type GraphicSpec = z.infer<typeof graphicSpec>;
type ImageSpec = z.infer<typeof imageSpec>;
export type TableSpec = z.infer<typeof tableSpec>;

export const backgroundSpec = z
  .object({
    color: color.optional().describe("A solid colour"),
    gradient: z
      .object({
        angle: z
          .number()
          .min(0)
          .max(360)
          .optional()
          .describe("Degrees; 0 runs left to right, 90 top to bottom"),
        colors: z.array(color).min(2).max(8),
      })
      .optional()
      .describe("A linear gradient, colours spread evenly"),
  })
  .refine((spec) => Boolean(spec.color) !== Boolean(spec.gradient), {
    message: "Give either color or gradient",
  });
type BackgroundSpec = z.infer<typeof backgroundSpec>;

export const toBackground = (spec: BackgroundSpec): Background => {
  if (spec.gradient) {
    const { angle = 90, colors } = spec.gradient;
    const last = colors.length - 1;
    return {
      angle,
      stops: colors.map((stop, index) => ({
        color: stop,
        offset: index / last,
      })),
      type: "linear",
    };
  }
  return { color: spec.color ?? "#ffffff", type: "solid" };
};

// Top-left corner for a box of `size` at a keyword spot on the page
export const placeBox = (where: Placement, size: Size, page: Size) => {
  const margin = Math.round(
    Math.min(page.width, page.height) * PLACEMENT_MARGIN
  );
  const left = margin;
  const right = page.width - size.width - margin;
  const top = margin;
  const bottom = page.height - size.height - margin;
  const middleX = (page.width - size.width) / 2;
  const middleY = (page.height - size.height) / 2;
  const spots: Record<Placement, { x: number; y: number }> = {
    bottom: { x: middleX, y: bottom },
    "bottom-left": { x: left, y: bottom },
    "bottom-right": { x: right, y: bottom },
    center: { x: middleX, y: middleY },
    left: { x: left, y: middleY },
    right: { x: right, y: middleY },
    top: { x: middleX, y: top },
    "top-left": { x: left, y: top },
    "top-right": { x: right, y: top },
  };
  return spots[where];
};

// Where a box goes: explicit x/y win, then a keyword, then the factory's
// own spot (the page's centre); a lone x or y keeps the other
const position = (
  spec: { x?: number; y?: number; place?: Placement },
  size: Size,
  page: Size,
  fallback: { x: number; y: number }
) => {
  const base = spec.place ? placeBox(spec.place, size, page) : fallback;
  return { x: spec.x ?? base.x, y: spec.y ?? base.y };
};

// Rough rendered height of a text box: lines at its wrap width
const estimateTextHeight = (
  text: Pick<
    TextElement,
    | "autoWidth"
    | "text"
    | "fontSize"
    | "lineHeight"
    | "letterSpacingEm"
    | "width"
  >
): number => {
  const glyph = text.fontSize * (AVERAGE_GLYPH_EM + text.letterSpacingEm);
  const wrap = text.autoWidth ? Number.POSITIVE_INFINITY : text.width;
  const perLine = Math.max(1, Math.floor(wrap / Math.max(glyph, 1)));
  const lines = text.text
    .split("\n")
    .reduce(
      (count, paragraph) =>
        count + Math.max(1, Math.ceil(paragraph.length / perLine)),
      0
    );
  return lines * text.fontSize * text.lineHeight;
};

// Fields an agent may never set: they'd turn the element into another one,
// or (with an id already in use) make a new element overwrite that one
const FIXED_FIELDS = new Set([
  "id",
  "type",
  "tightBox",
  "legacyAnchorDeviceId",
]);

// Validates a built element as the save route would, keeping fields this
// version of the schema doesn't know (like the route does). Fields the
// agent supplied itself must be known ones, so a typo is an error rather
// than a change that silently does nothing.
const finishElement = (
  raw: Record<string, unknown>,
  supplied: Record<string, unknown> = {}
): DesignElement => {
  const blocked = Object.keys(supplied).filter((key) => FIXED_FIELDS.has(key));
  if (blocked.length > 0) {
    throw new Error(`Can't set ${blocked.join(", ")}`);
  }
  const parsed = elementSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(z.prettifyError(parsed.error));
  }
  const unknown = Object.keys(supplied).filter(
    (key) => !Object.hasOwn(parsed.data, key)
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown field(s) for a ${parsed.data.type}: ${unknown.join(", ")}`
    );
  }
  return keepUnknownFields(raw, parsed.data);
};

const common = (spec: {
  name?: string;
  opacity?: number;
  rotation?: number;
}) => ({
  ...(spec.name === undefined ? {} : { name: spec.name }),
  ...(spec.opacity === undefined ? {} : { opacity: spec.opacity }),
  ...(spec.rotation === undefined ? {} : { rotation: spec.rotation }),
});

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

// px = em × fontSize, as Konva draws text shadows. Friendly names are em
// (same as add_elements); if a value is outside the em range, treat it as
// page pixels and convert.
const emFrom = (
  canonical: unknown,
  friendly: unknown,
  fontSize: number | undefined,
  maxEm: number
): number | undefined => {
  const named = finiteNumber(canonical);
  if (named !== undefined) {
    return named;
  }
  const value = finiteNumber(friendly);
  if (value === undefined) {
    return undefined;
  }
  if (fontSize !== undefined && fontSize > 0 && Math.abs(value) > maxEm) {
    return value / fontSize;
  }
  return value;
};

// The editor's shadow sliders, in em (effects-properties.tsx)
const SHADOW_BLUR_MAX_EM = 1;
const SHADOW_OFFSET_MAX_EM = 0.5;

// Whether a shadow's plain blur/offsetX/offsetY are page pixels. One answer
// for the whole shadow: deciding per field read { blur: 10, offsetY: 6 } as
// a 10 px blur with a 6 em (600 px at 100 px) drop. Any plain value past
// the editor's range means px.
const shadowInPx = (record: Record<string, unknown>): boolean => {
  const blur = finiteNumber(record.blur);
  const offsets = [finiteNumber(record.offsetX), finiteNumber(record.offsetY)];
  return (
    (blur !== undefined && Math.abs(blur) > SHADOW_BLUR_MAX_EM) ||
    offsets.some(
      (offset) =>
        offset !== undefined && Math.abs(offset) > SHADOW_OFFSET_MAX_EM
    )
  );
};

// A plain shadow value in em: as given, or px / fontSize
const shadowEm = (
  canonical: unknown,
  plain: unknown,
  scale: number
): number | undefined => {
  const named = finiteNumber(canonical);
  if (named !== undefined) {
    return named;
  }
  const value = finiteNumber(plain);
  return value === undefined ? undefined : value / scale;
};

const canonicalizeShadow = (shadow: unknown, fontSize?: number): unknown => {
  const record = asRecord(shadow);
  if (!record) {
    return shadow;
  }
  const scale =
    fontSize !== undefined && fontSize > 0 && shadowInPx(record) ? fontSize : 1;
  const blurEm = shadowEm(record.blurEm, record.blur, scale);
  const offsetXEm = shadowEm(record.offsetXEm, record.offsetX, scale);
  const offsetYEm = shadowEm(record.offsetYEm, record.offsetY, scale);
  const next: Record<string, unknown> = { ...record };
  delete next.blur;
  delete next.offsetX;
  delete next.offsetY;
  if (blurEm !== undefined) {
    next.blurEm = blurEm;
  }
  if (offsetXEm !== undefined) {
    next.offsetXEm = offsetXEm;
  }
  if (offsetYEm !== undefined) {
    next.offsetYEm = offsetYEm;
  }
  return next;
};

const canonicalizeStroke = (stroke: unknown, fontSize?: number): unknown => {
  const record = asRecord(stroke);
  if (!record) {
    return stroke;
  }
  const widthEm = emFrom(record.widthEm, record.width, fontSize, 1);
  const next: Record<string, unknown> = { ...record };
  delete next.width;
  if (widthEm !== undefined) {
    next.widthEm = widthEm;
  }
  return next;
};

const canonicalizeHighlight = (
  highlight: unknown,
  fontSize?: number
): unknown => {
  const record = asRecord(highlight);
  if (!record) {
    return highlight;
  }
  const paddingEm = emFrom(record.paddingEm, record.padding, fontSize, 2);
  const next: Record<string, unknown> = { ...record };
  delete next.padding;
  if (paddingEm !== undefined) {
    next.paddingEm = paddingEm;
  }
  return next;
};

const canonicalizeElementChanges = (
  changes: Record<string, unknown>,
  fontSize?: number
): Record<string, unknown> => {
  const next = { ...changes };
  if (Object.hasOwn(next, "shadow")) {
    next.shadow = canonicalizeShadow(next.shadow, fontSize);
  }
  if (Object.hasOwn(next, "stroke")) {
    next.stroke = canonicalizeStroke(next.stroke, fontSize);
  }
  if (Object.hasOwn(next, "highlight")) {
    next.highlight = canonicalizeHighlight(next.highlight, fontSize);
  }
  return next;
};

const shadowFromSpec = (spec: TextSpec, fontSize: number) => {
  if (!spec.shadow) {
    return null;
  }
  const canonical = asRecord(canonicalizeShadow(spec.shadow, fontSize)) ?? {};
  return {
    blurEm: finiteNumber(canonical.blurEm) ?? 0.08,
    color: typeof canonical.color === "string" ? canonical.color : "#000000b3",
    offsetXEm: finiteNumber(canonical.offsetXEm) ?? 0,
    offsetYEm: finiteNumber(canonical.offsetYEm) ?? 0.06,
  };
};

// The look a text spec asks for, on top of the heading preset's
const textStyle = (spec: TextSpec, fontSize: number) => ({
  highlight: spec.highlight
    ? {
        color: spec.highlight.color,
        paddingEm: spec.highlight.paddingEm ?? spec.highlight.padding ?? 0.25,
        radiusEm: 0.15,
      }
    : null,
  shadow: shadowFromSpec(spec, fontSize),
  stroke: spec.outline
    ? {
        color: spec.outline.color,
        widthEm: spec.outline.widthEm ?? spec.outline.width ?? 0.05,
      }
    : null,
});

export const buildText = (spec: TextSpec, page: Size): DesignElement => {
  if (spec.font && !findFont(spec.font)) {
    throw new Error(`Unknown font "${spec.font}"; see list_fonts`);
  }
  const base = createTextElement("heading", page);
  const wrapping = spec.width !== undefined;
  const fontSize =
    finiteNumber(spec.advanced?.fontSize) ?? spec.fontSize ?? base.fontSize;
  const draft: TextElement = {
    ...base,
    ...common(spec),
    ...textStyle(spec, fontSize),
    align: spec.align ?? base.align,
    autoWidth: !wrapping,
    fill: spec.color ?? base.fill,
    fontId: spec.font ?? base.fontId,
    fontSize,
    italic: spec.italic ?? false,
    letterSpacingEm: spec.letterSpacing ?? 0,
    lineHeight: spec.lineHeight ?? base.lineHeight,
    name: spec.name ?? spec.text.slice(0, 40),
    text: spec.text,
    uppercase: spec.uppercase ?? false,
    weight: spec.weight ?? base.weight,
    width: spec.width ?? base.width,
  };
  const text = wrapping ? draft : sizeNewText(draft);
  const size = {
    height: estimateTextHeight(text),
    width: text.width,
  };
  const centred = {
    x: (page.width - size.width) / 2,
    y: (page.height - size.height) / 2,
  };
  return finishElement(
    {
      ...text,
      ...position(spec, size, page, centred),
      ...spec.advanced,
    },
    spec.advanced
  );
};

export const buildBox = (spec: BoxSpec, page: Size): DesignElement => {
  const base = createBoxElement(spec.type, page);
  const size = {
    height: spec.height ?? base.height,
    width: spec.width ?? base.width,
  };
  return finishElement(
    {
      ...base,
      ...common(spec),
      cornerRadius: spec.cornerRadius ?? 0,
      fill: spec.fill === undefined ? base.fill : spec.fill,
      stroke: spec.stroke ?? base.stroke,
      strokeWidth: spec.strokeWidth ?? (spec.stroke ? 4 : 0),
      ...size,
      ...position(spec, size, page, {
        x: (page.width - size.width) / 2,
        y: (page.height - size.height) / 2,
      }),
      ...spec.advanced,
    },
    spec.advanced
  );
};

// Lines keep their geometry in points relative to x/y
export const buildLine = (spec: LineSpec, page: Size): DesignElement => {
  const base = createLinearElement(spec.type, page);
  return finishElement(
    {
      ...base,
      ...common(spec),
      points: [0, 0, spec.x2 - spec.x1, spec.y2 - spec.y1],
      stroke: spec.color ?? base.stroke,
      strokeWidth: spec.strokeWidth ?? base.strokeWidth,
      x: spec.x1,
      y: spec.y1,
      ...spec.advanced,
    },
    spec.advanced
  );
};

export const buildGraphic = (
  spec: GraphicSpec,
  entry: GraphicEntry,
  page: Size
): DesignElement => {
  const base = createGraphicElement(entry, page);
  const longer = Math.max(base.width, base.height);
  const scale = spec.size ? spec.size / longer : 1;
  const size = { height: base.height * scale, width: base.width * scale };
  const palette = spec.colors
    ? base.palette.map((paint, index) => spec.colors?.[index] ?? paint)
    : base.palette;
  return finishElement(
    {
      ...base,
      ...common(spec),
      palette,
      ...size,
      ...position(spec, size, page, {
        x: (page.width - size.width) / 2,
        y: (page.height - size.height) / 2,
      }),
      ...spec.advanced,
    },
    spec.advanced
  );
};

export const buildImage = (
  spec: ImageSpec,
  asset: { id: string; width: number; height: number },
  page: Size
): DesignElement => {
  const base = createImageElement(
    { ...asset, name: spec.name ?? "Image" },
    page
  );
  const aspect = asset.width / asset.height;
  let size = { height: base.height, width: base.width };
  if (spec.width && spec.height) {
    size = { height: spec.height, width: spec.width };
  } else if (spec.width) {
    size = { height: spec.width / aspect, width: spec.width };
  } else if (spec.height) {
    size = { height: spec.height, width: spec.height * aspect };
  }
  return finishElement(
    {
      ...base,
      ...common(spec),
      cornerRadius: spec.cornerRadius ?? 0,
      ...size,
      ...position(spec, size, page, {
        x: (page.width - size.width) / 2,
        y: (page.height - size.height) / 2,
      }),
      ...spec.advanced,
    },
    spec.advanced
  );
};

// The table's look on top of the factory's
const tableStyle = (spec: TableSpec) => ({
  ...(spec.align === undefined ? {} : { align: spec.align }),
  ...(spec.borderColor === undefined ? {} : { borderColor: spec.borderColor }),
  ...(spec.borderWidth === undefined ? {} : { borderWidth: spec.borderWidth }),
  ...(spec.borders === undefined ? {} : { borders: spec.borders }),
  ...(spec.color === undefined ? {} : { color: spec.color }),
  ...(spec.fill === undefined ? {} : { fill: spec.fill }),
  ...(spec.header === undefined ? {} : { header: spec.header }),
  ...(spec.headerColor === undefined ? {} : { headerColor: spec.headerColor }),
  ...(spec.headerFill === undefined ? {} : { headerFill: spec.headerFill }),
  ...(spec.stripeFill === undefined ? {} : { stripeFill: spec.stripeFill }),
});

// Rows start a line of text tall (with padding) and grow to fit their text
// once an editor measures it
export const buildTable = (spec: TableSpec, page: Size): DesignElement => {
  if (spec.font && !findFont(spec.font)) {
    throw new Error(`Unknown font "${spec.font}"; see list_fonts`);
  }
  const columns = Math.max(1, ...spec.rows.map((row) => row.length));
  const base = createTableElement(page, { columns, rows: spec.rows.length });
  const fontSize = spec.fontSize ?? base.fontSize;
  const padding = Math.round(fontSize * 0.6);
  const rowHeight = Math.round(fontSize * base.lineHeight + padding * 2);
  const size = {
    height: rowHeight * spec.rows.length,
    width: spec.width ?? base.width,
  };
  const widths = spec.columnWidths ?? [];
  return finishElement(
    {
      ...base,
      ...common(spec),
      ...tableStyle(spec),
      borderWidth: spec.borderWidth ?? Math.max(1, Math.round(fontSize / 16)),
      cells: spec.rows.map((row) =>
        Array.from({ length: columns }, (_cell, column) => ({
          text: row[column] ?? "",
        }))
      ),
      columns: base.columns.map((share, column) => widths[column] ?? share),
      fontId: spec.font ?? base.fontId,
      fontSize,
      padding,
      rows: spec.rows.map(() => 1),
      ...size,
      ...position(spec, size, page, {
        x: (page.width - size.width) / 2,
        y: (page.height - size.height) / 2,
      }),
      ...spec.advanced,
    },
    spec.advanced
  );
};

// An element with some of its fields replaced, checked like a new one
export const patchElement = (
  element: DesignElement,
  changes: Record<string, unknown>
): DesignElement => {
  const fontSize =
    finiteNumber(changes.fontSize) ??
    ("fontSize" in element ? element.fontSize : undefined);
  // Images and frames store shadows in px; only text uses em aliases.
  const next =
    element.type === "text"
      ? canonicalizeElementChanges(changes, fontSize)
      : changes;
  return finishElement({ ...element, ...next }, next);
};

// Graphics carry their vector art, which is long and of no use to an agent
// reading the design: show the rest
export const summarizeElement = (
  element: DesignElement
): Record<string, unknown> => {
  if (element.type === "graphic") {
    const { layers, ...rest } = element;
    return { ...rest, layers: `${layers.length} vector layers` };
  }
  if (element.type === "text") {
    return {
      ...element,
      estimatedHeight: Math.round(estimateTextHeight(element)),
    };
  }
  return element;
};
