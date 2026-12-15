import { coverCrop } from "@/lib/document/crop";
import { DEFAULT_FRAME_SHAPE } from "@/lib/document/frame-shapes";
import { centerIn, clampCanvasSize, fitWithin } from "@/lib/document/geometry";
import type { Point, Size } from "@/lib/document/geometry";
import {
  DOCUMENT_VERSION,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
} from "@/lib/document/schema";
import type {
  DesignDocument,
  DesignElement,
  EllipseElement,
  FrameElement,
  GraphicElement,
  ImageElement,
  LinearElement,
  MockupElement,
  RectElement,
  TableElement,
  TextElement,
} from "@/lib/document/schema";
import { DEFAULT_FONT_ID } from "@/lib/fonts/catalog";
import type { GraphicEntry } from "@/lib/graphics/entry";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { sizeNewText } from "@/lib/text/fit";

const HEX_BYTE = Array.from({ length: 256 }, (_, byte) =>
  byte.toString(16).padStart(2, "0")
);

// RFC 4122 v4 from getRandomValues, which (unlike randomUUID) also works
// outside secure contexts, e.g. opening the dev server via a LAN IP
const randomUuid = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // Version nibble = 4 and variant bits = 10, set arithmetically
  bytes[6] = ((bytes[6] ?? 0) % 16) + 64;
  bytes[8] = ((bytes[8] ?? 0) % 64) + 128;
  const hex = [...bytes].map((byte) => HEX_BYTE[byte] ?? "00").join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const createId = (): string =>
  typeof crypto.randomUUID === "function" ? crypto.randomUUID() : randomUuid();

export const DEFAULT_BACKGROUND_COLOR = "#ffffff";
const DEFAULT_BOX_FILL = "#ff3b30";
const DEFAULT_SHAPE_STROKE = "#111111";

export const createDocument = (size: Size): DesignDocument => ({
  background: { color: DEFAULT_BACKGROUND_COLOR, type: "solid" },
  elements: [],
  height: size.height,
  version: DOCUMENT_VERSION,
  width: size.width,
});

const baseFields = (name: string) => ({
  groupId: null,
  id: createId(),
  locked: false,
  name,
  opacity: 1,
  rotation: 0,
  visible: true,
});

// Images land at most 80% of the page, centered on a point (drop/paste)
const IMAGE_MAX_PAGE_RATIO = 0.8;

export const createImageElement = (
  asset: { id: string; width: number; height: number; name?: string },
  page: Size,
  at?: Point
): ImageElement => {
  const bounds = {
    height: page.height * IMAGE_MAX_PAGE_RATIO,
    width: page.width * IMAGE_MAX_PAGE_RATIO,
  };
  const size =
    asset.width > bounds.width || asset.height > bounds.height
      ? fitWithin(asset, bounds)
      : { height: asset.height, width: asset.width };
  const origin = at
    ? { x: at.x - size.width / 2, y: at.y - size.height / 2 }
    : centerIn(size, page);

  return {
    ...baseFields(asset.name ?? "Image"),
    assetId: asset.id,
    cornerRadius: 0,
    crop: null,
    filter: null,
    flipX: false,
    flipY: false,
    glow: null,
    height: size.height,
    outline: null,
    shadow: null,
    type: "image",
    width: size.width,
    x: origin.x,
    y: origin.y,
  };
};

export type TextPreset =
  | "heading"
  | "subheading"
  | "body"
  | "outlined"
  | "label"
  | "shadow";

interface TextPresetConfig {
  name: string;
  text: string;
  // Relative to page height so presets read well at any resolution
  sizeRatio: number;
  fontId: string;
  weight: number;
  uppercase: boolean;
  lineHeight: number;
  style?: Partial<
    Pick<TextElement, "fill" | "stroke" | "shadow" | "highlight">
  >;
}

export const TEXT_PRESETS: Record<TextPreset, TextPresetConfig> = {
  body: {
    fontId: "inter",
    lineHeight: 1.3,
    name: "Body",
    sizeRatio: 0.045,
    text: "Add a little bit of body text",
    uppercase: false,
    weight: 400,
  },
  heading: {
    fontId: DEFAULT_FONT_ID,
    lineHeight: 1.05,
    name: "Heading",
    sizeRatio: 0.14,
    text: "Add a heading",
    uppercase: true,
    weight: 400,
  },
  label: {
    fontId: "montserrat",
    lineHeight: 1.1,
    name: "Label",
    sizeRatio: 0.07,
    style: {
      highlight: { color: "#ffd60a", paddingEm: 0.25, radiusEm: 0.15 },
    },
    text: "New video",
    uppercase: true,
    weight: 800,
  },
  outlined: {
    fontId: DEFAULT_FONT_ID,
    lineHeight: 1.05,
    name: "Outlined title",
    sizeRatio: 0.16,
    style: {
      fill: "#ffffff",
      shadow: {
        blurEm: 0.08,
        color: "#000000b3",
        offsetXEm: 0,
        offsetYEm: 0.06,
      },
      stroke: { color: "#111111", widthEm: 0.05 },
    },
    text: "Big title",
    uppercase: true,
    weight: 400,
  },
  shadow: {
    fontId: "bebas-neue",
    lineHeight: 1,
    name: "Shadow caption",
    sizeRatio: 0.12,
    style: {
      fill: "#ffffff",
      shadow: {
        blurEm: 0.15,
        color: "#000000cc",
        offsetXEm: 0.04,
        offsetYEm: 0.04,
      },
    },
    text: "Watch this",
    uppercase: false,
    weight: 400,
  },
  subheading: {
    fontId: "montserrat",
    lineHeight: 1.15,
    name: "Subheading",
    sizeRatio: 0.07,
    text: "Add a subheading",
    uppercase: false,
    weight: 700,
  },
};

export const createTextElement = (
  preset: TextPreset,
  page: Size
): TextElement => {
  const config = TEXT_PRESETS[preset];
  const fontSize = Math.max(8, Math.round(page.height * config.sizeRatio));
  // Rough first-render height; the canvas measures the real one
  const height = fontSize * config.lineHeight;
  const draft: TextElement = {
    ...baseFields(config.name),
    align: "center",
    autoWidth: true,
    curve: 0,
    effect: null,
    fill: "#111111",
    fillGradient: null,
    fontId: config.fontId,
    fontSize,
    highlight: null,
    italic: false,
    letterSpacingEm: 0,
    lineHeight: config.lineHeight,
    marks: [],
    shadow: null,
    strike: false,
    stroke: null,
    text: config.text,
    type: "text",
    underline: false,
    uppercase: config.uppercase,
    weight: config.weight,
    width: 1,
    x: 0,
    y: 0,
    ...config.style,
  };
  const { width } = sizeNewText(draft);
  const origin = centerIn({ height, width }, page);

  return {
    ...draft,
    width,
    x: origin.x,
    y: origin.y,
  };
};

export const createBoxElement = (
  type: "rect" | "ellipse",
  page: Size
): RectElement | EllipseElement => {
  const side = Math.round(Math.min(page.width, page.height) * 0.35);
  const size = { height: side, width: side };
  const origin = centerIn(size, page);
  const fields = {
    ...baseFields(type === "rect" ? "Rectangle" : "Ellipse"),
    cornerRadius: 0,
    fill: DEFAULT_BOX_FILL,
    height: size.height,
    stroke: DEFAULT_SHAPE_STROKE,
    strokeWidth: 0,
    width: size.width,
    x: origin.x,
    y: origin.y,
  };
  return type === "rect"
    ? { ...fields, type: "rect" }
    : { ...fields, type: "ellipse" };
};

// An empty frame in the middle of the page, waiting for a photo
export const createFrameElement = (
  page: Size,
  shape: string = DEFAULT_FRAME_SHAPE
): FrameElement => {
  const side = Math.round(Math.min(page.width, page.height) * 0.4);
  const origin = centerIn({ height: side, width: side }, page);
  return {
    ...baseFields("Frame"),
    assetId: null,
    crop: null,
    filter: null,
    flipX: false,
    flipY: false,
    glow: null,
    height: side,
    outline: null,
    shadow: null,
    shape,
    type: "frame",
    width: side,
    x: origin.x,
    y: origin.y,
  };
};

// Mockups land as large as fits in this share of the page
const MOCKUP_PAGE_RATIO = 0.7;

// The part of a picture a device's screen shows when it covers the screen
export const mockupCoverCrop = (photo: Size, device: DeviceMockup) =>
  coverCrop(photo, { height: 1, width: device.screenAspect });

// A device in the middle of the page, empty or showing a picture cropped to
// cover its screen. The box takes the device art's aspect.
export const createMockupElement = (
  page: Size,
  device: DeviceMockup,
  assetId: string | null = null,
  photo?: Size
): MockupElement => {
  const size = fitWithin(device.size, {
    height: page.height * MOCKUP_PAGE_RATIO,
    width: page.width * MOCKUP_PAGE_RATIO,
  });
  const origin = centerIn(size, page);
  return {
    ...baseFields(device.label),
    assetId,
    crop: assetId && photo ? mockupCoverCrop(photo, device) : null,
    deviceId: device.id,
    height: size.height,
    type: "mockup",
    width: size.width,
    x: origin.x,
    y: origin.y,
  };
};

// A new design's mockup takes this much of its page, leaving a margin round
// the device
const MOCKUP_DESIGN_FILL = 0.9;

// "Use in a design" → "New design": a white page the size of the device's
// art (within the canvas limits) with an empty mockup of it, centred and
// filling 90% of the page
export const createMockupDocument = (device: DeviceMockup): DesignDocument => {
  const page = {
    height: clampCanvasSize(device.size.height),
    width: clampCanvasSize(device.size.width),
  };
  const size = fitWithin(device.size, {
    height: page.height * MOCKUP_DESIGN_FILL,
    width: page.width * MOCKUP_DESIGN_FILL,
  });
  const mockup: MockupElement = {
    ...createMockupElement(page, device),
    ...size,
    ...centerIn(size, page),
  };
  return { ...createDocument(page), elements: [mockup] };
};

export const createLinearElement = (
  type: "line" | "arrow",
  page: Size
): LinearElement => {
  const length = Math.round(page.width * 0.4);
  const fields = {
    ...baseFields(type === "line" ? "Line" : "Arrow"),
    points: [0, 0, length, 0] as [number, number, number, number],
    stroke: DEFAULT_SHAPE_STROKE,
    strokeWidth: Math.max(2, Math.round(page.height * 0.012)),
    x: (page.width - length) / 2,
    y: page.height / 2,
  };
  return type === "line"
    ? { ...fields, type: "line" }
    : { ...fields, type: "arrow" };
};

// Graphics land with their longer side at a quarter of the page's shorter
// side, centred on the page or on a point (drop)
const GRAPHIC_PAGE_RATIO = 0.25;

export const createGraphicElement = (
  entry: GraphicEntry,
  page: Size,
  at?: Point
): GraphicElement => {
  const art = { height: entry.viewBox[3], width: entry.viewBox[2] };
  const side = Math.min(page.width, page.height) * GRAPHIC_PAGE_RATIO;
  const size = fitWithin(art, { height: side, width: side });
  const origin = at
    ? { x: at.x - size.width / 2, y: at.y - size.height / 2 }
    : centerIn(size, page);
  return {
    ...baseFields(entry.name),
    flipX: false,
    flipY: false,
    height: size.height,
    kind: entry.kind,
    layers: entry.layers,
    outline: null,
    palette: [...entry.palette],
    source: entry.id,
    strokeScale: 1,
    type: "graphic",
    viewBox: entry.viewBox,
    width: size.width,
    x: origin.x,
    y: origin.y,
  };
};

// Tables land at most this share of the page wide, with type sized to the
// page like body text
const TABLE_PAGE_RATIO = 0.7;
const TABLE_FONT_RATIO = 0.03;
const TABLE_MIN_FONT_SIZE = 8;
const TABLE_LINE_HEIGHT = 1.3;
const TABLE_PADDING_EM = 0.6;
const DEFAULT_TABLE_SIZE = { columns: 3, rows: 3 } as const;

export const createTableElement = (
  page: Size,
  grid: { rows: number; columns: number } = DEFAULT_TABLE_SIZE
): TableElement => {
  const rows = Math.max(1, Math.min(MAX_TABLE_ROWS, Math.round(grid.rows)));
  const columns = Math.max(
    1,
    Math.min(MAX_TABLE_COLUMNS, Math.round(grid.columns))
  );
  const fontSize = Math.max(
    TABLE_MIN_FONT_SIZE,
    Math.round(Math.min(page.width, page.height) * TABLE_FONT_RATIO)
  );
  const padding = Math.round(fontSize * TABLE_PADDING_EM);
  const rowHeight = Math.round(fontSize * TABLE_LINE_HEIGHT + padding * 2);
  const size = {
    height: rowHeight * rows,
    width: Math.round(page.width * TABLE_PAGE_RATIO),
  };
  const origin = centerIn(size, page);
  return {
    ...baseFields("Table"),
    align: "left",
    borderColor: "#d4d4d8",
    borderWidth: Math.max(1, Math.round(fontSize / 16)),
    borders: "all",
    cells: Array.from({ length: rows }, (_row, row) =>
      Array.from({ length: columns }, (_cell, column) => ({
        text: row === 0 ? `Heading ${column + 1}` : "",
      }))
    ),
    color: "#111111",
    columns: Array.from({ length: columns }, () => 1),
    fill: "#ffffff",
    fontId: "inter",
    fontSize,
    header: true,
    headerColor: "#ffffff",
    headerFill: "#18181b",
    height: size.height,
    italic: false,
    lineHeight: TABLE_LINE_HEIGHT,
    padding,
    rows: Array.from({ length: rows }, () => 1),
    stripeFill: null,
    type: "table",
    verticalAlign: "middle",
    weight: 400,
    width: size.width,
    x: origin.x,
    y: origin.y,
  };
};

const DUPLICATE_OFFSET = 24;

export const duplicateElement = <T extends DesignElement>(element: T): T => ({
  ...element,
  id: createId(),
  locked: false,
  name: `${element.name} copy`,
  x: element.x + DUPLICATE_OFFSET,
  y: element.y + DUPLICATE_OFFSET,
});
