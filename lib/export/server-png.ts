import sharp from "sharp";

import { isNonePaint } from "@/lib/document/color";
import { cropToPixels, fullPhotoSize } from "@/lib/document/crop";
import type { Rect, Size } from "@/lib/document/geometry";
import type {
  Background,
  DesignDocument,
  DesignElement,
  GraphicElement,
  ImageCrop,
  ImageElement,
  LinearElement,
  MockupElement,
  TableElement,
  TextElement,
} from "@/lib/document/schema";
import { pngSize } from "@/lib/export/png-size";
import {
  fontFaceKey,
  linePathData,
  lineWidth,
  loadDocumentFonts,
} from "@/lib/export/server-fonts";
import type { LoadedFont } from "@/lib/export/server-fonts";
import {
  FALLBACK_FAMILIES,
  cssFamily,
  getFont,
  nearestWeight,
} from "@/lib/fonts/catalog";
import { artTransform, outlineReach } from "@/lib/graphics/draw";
import { paletteColor } from "@/lib/graphics/paint";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { deviceCrop } from "@/lib/mockups/device-box";
import {
  UnreadablePictureError,
  mockupRasterSize,
  readDeviceLayers,
  renderMockupPng,
  resizeLayers,
} from "@/lib/mockups/raster";
import type { DeviceLayers } from "@/lib/mockups/raster";

export interface PageImage {
  bytes: Uint8Array;
  mimeType: string;
}

const escapeXml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const svgAttr = (value: string): string => escapeXml(value);

const dataUri = (image: PageImage): string =>
  `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;

const backgroundSvg = (background: Background, size: Size): string => {
  if (background.type === "solid") {
    return `<rect width="${size.width}" height="${size.height}" fill="${svgAttr(background.color)}"/>`;
  }
  const id = "page-bg";
  const rad = ((background.angle - 90) * Math.PI) / 180;
  const x2 = (Math.cos(rad) * 0.5 + 0.5).toFixed(4);
  const y2 = (Math.sin(rad) * 0.5 + 0.5).toFixed(4);
  const x1 = (0.5 - Math.cos(rad) * 0.5).toFixed(4);
  const y1 = (0.5 - Math.sin(rad) * 0.5).toFixed(4);
  const stops = background.stops
    .map(
      (stop) =>
        `<stop offset="${stop.offset}" stop-color="${svgAttr(stop.color)}"/>`
    )
    .join("");
  return `<defs><linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient></defs><rect width="${size.width}" height="${size.height}" fill="url(#${id})"/>`;
};

type FontMap = ReadonlyMap<string, LoadedFont>;

const faceOf = (
  fontId: string,
  weight: number,
  italic: boolean,
  fonts: FontMap
): LoadedFont | undefined => {
  const font = getFont(fontId);
  return fonts.get(
    fontFaceKey(font.id, nearestWeight(font, weight), italic && font.italic)
  );
};

// Konva (and the editor) rotate a group around its top-left, which after
// translate(x, y) is the SVG origin. A rotate(θ x y) here would treat the
// page coordinates as a pivot in local space and swing the art off-canvas.
export const elementTransform = (
  element: Pick<DesignElement, "x" | "y" | "rotation">
): string => {
  const rotate = element.rotation === 0 ? "" : ` rotate(${element.rotation})`;
  return `translate(${element.x} ${element.y})${rotate}`;
};

const wrapGroup = (element: DesignElement, inner: string): string => {
  const opacity = element.opacity === 1 ? "" : ` opacity="${element.opacity}"`;
  return `<g transform="${elementTransform(element)}"${opacity}>${inner}</g>`;
};

const boxSvg = (element: DesignElement & { type: "rect" | "ellipse" }) => {
  const fill = isNonePaint(element.fill)
    ? "none"
    : svgAttr(element.fill ?? "none");
  const stroke =
    element.strokeWidth > 0
      ? ` stroke="${svgAttr(element.stroke)}" stroke-width="${element.strokeWidth}"`
      : "";
  if (element.type === "ellipse") {
    return `<ellipse cx="${element.width / 2}" cy="${element.height / 2}" rx="${element.width / 2}" ry="${element.height / 2}" fill="${fill}"${stroke}/>`;
  }
  const radius =
    element.cornerRadius > 0 ? ` rx="${element.cornerRadius}"` : "";
  return `<rect width="${element.width}" height="${element.height}" fill="${fill}"${radius}${stroke}/>`;
};

const lineSvg = (element: LinearElement): string => {
  const [x1, y1, x2, y2] = element.points;
  const line = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${svgAttr(element.stroke)}" stroke-width="${element.strokeWidth}" stroke-linecap="round"/>`;
  if (element.type !== "arrow") {
    return line;
  }
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const length = element.strokeWidth * 3;
  const width = element.strokeWidth * 3;
  const left = angle + Math.PI - Math.atan2(width / 2, length);
  const right = angle + Math.PI + Math.atan2(width / 2, length);
  const ax = x2 + Math.cos(left) * Math.hypot(length, width / 2);
  const ay = y2 + Math.sin(left) * Math.hypot(length, width / 2);
  const bx = x2 + Math.cos(right) * Math.hypot(length, width / 2);
  const by = y2 + Math.sin(right) * Math.hypot(length, width / 2);
  return `${line}<polygon points="${x2},${y2} ${ax},${ay} ${bx},${by}" fill="${svgAttr(element.stroke)}"/>`;
};

const alignedX = (
  align: "left" | "center" | "right",
  width: number,
  padding: number
): { anchor: string; x: number } => {
  if (align === "center") {
    return { anchor: "middle", x: width / 2 };
  }
  if (align === "right") {
    return { anchor: "end", x: width - padding };
  }
  return { anchor: "start", x: padding };
};

const AVERAGE_GLYPH_EM = 0.55;

const wrapLines = (
  element: TextElement,
  measureWidth?: (text: string) => number
): string[] => {
  const display = element.uppercase ? element.text.toUpperCase() : element.text;
  const glyph = element.fontSize * (AVERAGE_GLYPH_EM + element.letterSpacingEm);
  const widthOf =
    measureWidth ?? ((text: string) => text.length * Math.max(glyph, 1));
  const maxWidth = Math.max(glyph, element.width);
  const lines: string[] = [];
  for (const paragraph of display.split("\n")) {
    // Auto-width text grows to fit its lines and never wraps a word, as in
    // the editor. Its stored width is only an estimate until an editor
    // measures it (PR #8 review, F4).
    if (element.autoWidth || paragraph === "") {
      lines.push(paragraph);
      continue;
    }
    const words = paragraph.split(/\s+/u);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (widthOf(next) > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) {
      lines.push(line);
    }
  }
  return lines.length > 0 ? lines : [""];
};

const textStroke = (element: TextElement): string =>
  element.stroke
    ? ` stroke="${svgAttr(element.stroke.color)}" stroke-width="${element.stroke.widthEm * element.fontSize}" paint-order="stroke fill"`
    : "";

const textShadow = (element: TextElement): string =>
  element.shadow
    ? ` filter="drop-shadow(${element.shadow.offsetXEm * element.fontSize}px ${element.shadow.offsetYEm * element.fontSize}px ${element.shadow.blurEm * element.fontSize}px ${svgAttr(element.shadow.color)})"`
    : "";

const highlightRect = (
  element: TextElement,
  lineCount: number,
  width = element.width
): string => {
  if (!element.highlight) {
    return "";
  }
  const lineHeight = element.fontSize * element.lineHeight;
  const pad = element.highlight.paddingEm * element.fontSize;
  return `<rect x="${-pad}" y="${-pad}" width="${width + pad * 2}" height="${lineCount * lineHeight + pad * 2}" rx="${element.highlight.radiusEm * element.fontSize}" fill="${svgAttr(element.highlight.color)}"/>`;
};

const textAsPaths = (element: TextElement, face: LoadedFont): string => {
  const measure = (text: string) =>
    lineWidth(face, text, element.fontSize, element.letterSpacingEm);
  const lines = wrapLines(element, measure);
  const widths = lines.map(measure);
  // Auto-width text is as wide as its longest line
  const boxWidth = element.autoWidth ? Math.max(0, ...widths) : element.width;
  const lineHeight = element.fontSize * element.lineHeight;
  const paint = `fill="${svgAttr(element.fill)}"${textStroke(element)}`;
  const paths = lines
    .map((line, index) => {
      const width = widths[index] ?? 0;
      let x = 0;
      if (element.align === "center") {
        x = (boxWidth - width) / 2;
      } else if (element.align === "right") {
        x = boxWidth - width;
      }
      const y = element.fontSize + index * lineHeight;
      const d = linePathData(
        face,
        line,
        x,
        y,
        element.fontSize,
        element.letterSpacingEm
      );
      return d ? `<path d="${svgAttr(d)}" ${paint}/>` : "";
    })
    .join("");
  const glyphs = textShadow(element)
    ? `<g${textShadow(element)}>${paths}</g>`
    : paths;
  return `${highlightRect(element, lines.length, boxWidth)}${glyphs}`;
};

const textAsSvgText = (element: TextElement): string => {
  const font = getFont(element.fontId);
  const family = `${cssFamily(font)}, ${FALLBACK_FAMILIES[font.category]}`;
  const lines = wrapLines(element);
  const lineHeight = element.fontSize * element.lineHeight;
  const { anchor, x } = alignedX(element.align, element.width, 0);
  const style = `font-family: ${family}; font-size: ${element.fontSize}px; font-weight: ${element.weight}; font-style: ${element.italic ? "italic" : "normal"}; letter-spacing: ${element.letterSpacingEm}em;`;
  const tspans = lines
    .map((line, index) => {
      const dy = index === 0 ? element.fontSize : lineHeight;
      return `<tspan x="${x}" dy="${dy}">${escapeXml(line)}</tspan>`;
    })
    .join("");
  return `${highlightRect(element, lines.length)}<text fill="${svgAttr(element.fill)}" text-anchor="${anchor}" style="${svgAttr(style)}"${textStroke(element)}${textShadow(element)}>${tspans}</text>`;
};

const textSvg = (element: TextElement, fonts: FontMap): string => {
  const face = faceOf(element.fontId, element.weight, element.italic, fonts);
  if (!face) {
    return textAsSvgText(element);
  }
  // A face that breaks even glyph by glyph costs its look, not the export
  try {
    return textAsPaths(element, face);
  } catch {
    return textAsSvgText(element);
  }
};

// A picture the page's SVG holds once, in <defs>, however many elements
// draw it: drawn at `size` there, and scaled from it by each <use>
interface SharedPicture {
  id: string;
  image: PageImage;
  size: Size;
}

// Where an image element draws its whole photo, in its box's space: the
// box itself, or larger and shifted so the crop fills the box
const photoBox = (element: ImageElement): Rect => {
  if (!element.crop) {
    return { height: element.height, width: element.width, x: 0, y: 0 };
  }
  const width = element.width / element.crop.width;
  const height = element.height / element.crop.height;
  return {
    height,
    width,
    x: -element.crop.x * width,
    y: -element.crop.y * height,
  };
};

// An image or frame's photo as an image element: frames share its drawing
const framedImage = (element: DesignElement): ImageElement | null => {
  if (element.type === "image") {
    return element;
  }
  if (element.type === "frame" && element.assetId) {
    return {
      ...element,
      assetId: element.assetId,
      cornerRadius: 0,
      type: "image",
    };
  }
  return null;
};

// A hidden element, or one at 0% opacity, adds no pixels to the page
const drawsNothing = (element: DesignElement): boolean =>
  !element.visible || element.opacity === 0;

// The pictures the page's drawn images and frames draw, by asset id,
// each at the size its first element draws it
const pagePictures = (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage>
): Map<string, SharedPicture> => {
  const pictures = new Map<string, SharedPicture>();
  for (const element of document.elements) {
    const image = drawsNothing(element) ? null : framedImage(element);
    const picture = image ? images.get(image.assetId) : undefined;
    if (!(image && picture) || pictures.has(image.assetId)) {
      continue;
    }
    const { height, width } = photoBox(image);
    pictures.set(image.assetId, {
      id: `picture-${pictures.size}`,
      image: picture,
      size: { height, width },
    });
  }
  return pictures;
};

// Draws a shared picture over `box`
const pictureUseSvg = (picture: SharedPicture, box: Rect): string =>
  `<use href="#${picture.id}" transform="translate(${box.x} ${box.y}) scale(${box.width / picture.size.width} ${box.height / picture.size.height})"/>`;

const imageSvg = (
  element: ImageElement,
  pictures: ReadonlyMap<string, SharedPicture>
): string => {
  const picture = pictures.get(element.assetId);
  // A photo that wasn't read is a grey box. Only a mockup's picture fails
  // the export (mockupJobs), as only mockups fail the editor's downloads.
  if (!picture) {
    return `<rect width="${element.width}" height="${element.height}" fill="#e5e5e5"/>`;
  }
  const radius =
    element.cornerRadius > 0
      ? ` clip-path="inset(0 round ${element.cornerRadius})"`
      : "";
  const scaleX = element.flipX ? -1 : 1;
  const scaleY = element.flipY ? -1 : 1;
  const flip =
    scaleX === 1 && scaleY === 1
      ? ""
      : ` transform="translate(${element.flipX ? element.width : 0} ${element.flipY ? element.height : 0}) scale(${scaleX} ${scaleY})"`;
  const photo = pictureUseSvg(picture, photoBox(element));
  if (element.crop) {
    return `<svg width="${element.width}" height="${element.height}"${radius}${flip}>${photo}</svg>`;
  }
  return radius || flip ? `<g${radius}${flip}>${photo}</g>` : photo;
};

const graphicSvg = (element: GraphicElement): string => {
  const [a, b, c, d, e, f] = artTransform(
    element.viewBox,
    { height: element.height, width: element.width },
    element.flipX,
    element.flipY
  );
  const reach = outlineReach(element);
  const outline =
    element.outline && reach > 0
      ? element.layers
          .map((layer) => {
            const fill = paletteColor(element.palette, layer.fill);
            const stroke = paletteColor(element.palette, layer.stroke);
            if (!(fill || (stroke && layer.strokeWidth > 0))) {
              return "";
            }
            return `<path d="${svgAttr(layer.d)}" fill="${svgAttr(element.outline?.color ?? "")}" stroke="${svgAttr(element.outline?.color ?? "")}" stroke-width="${reach * 2}" stroke-linejoin="round" stroke-linecap="round"/>`;
          })
          .join("")
      : "";
  const layers = element.layers
    .map((layer) => {
      const fill = paletteColor(element.palette, layer.fill);
      const stroke = paletteColor(element.palette, layer.stroke);
      const fillAttr = fill ? ` fill="${svgAttr(fill)}"` : ` fill="none"`;
      const strokeAttr =
        stroke && layer.strokeWidth > 0
          ? ` stroke="${svgAttr(stroke)}" stroke-width="${layer.strokeWidth * element.strokeScale}" stroke-linecap="${layer.lineCap}" stroke-linejoin="${layer.lineJoin}"`
          : "";
      const opacity = layer.opacity === 1 ? "" : ` opacity="${layer.opacity}"`;
      const rule = layer.fillRule === "evenodd" ? ` fill-rule="evenodd"` : "";
      return `<path d="${svgAttr(layer.d)}"${fillAttr}${strokeAttr}${opacity}${rule}/>`;
    })
    .join("");
  return `<g transform="matrix(${a} ${b} ${c} ${d} ${e} ${f})">${outline}${layers}</g>`;
};

// A mockup composite drawn ahead (rendering it is async), shared by every
// mockup of the same device, picture and crop. The page's SVG holds its PNG
// once, in <defs> at its own pixel size, and each mockup draws it with <use>
// scaled to its box: 64 copies of one laptop are one PNG, not 64.
interface MockupComposite {
  // Its id in the SVG's <defs>
  id: string;
  png: Buffer;
  size: Size;
}

// Every picture and composite the page draws, once each
const pageDefs = (
  pictures: Iterable<SharedPicture>,
  composites: Iterable<MockupComposite>
): string => {
  const shared = new Map<string, SharedPicture>();
  for (const picture of pictures) {
    shared.set(picture.id, picture);
  }
  for (const { id, png, size } of composites) {
    shared.set(id, { id, image: { bytes: png, mimeType: "image/png" }, size });
  }
  if (shared.size === 0) {
    return "";
  }
  const images = [...shared.values()]
    .map(
      ({ id, image, size }) =>
        `<image id="${id}" href="${dataUri(image)}" width="${size.width}" height="${size.height}" preserveAspectRatio="none"/>`
    )
    .join("");
  return `<defs>${images}</defs>`;
};

// A mockup's composite stretched over its box; the group around it turns
// and places it. A device this build doesn't know, or an empty mockup whose
// device files failed to load, is a grey box.
const mockupSvg = (
  element: MockupElement,
  mockups: ReadonlyMap<string, MockupComposite>
): string => {
  const drawn = mockups.get(element.id);
  if (!drawn) {
    return `<rect width="${element.width}" height="${element.height}" fill="#e5e5e5"/>`;
  }
  const device = findDevice(element.deviceId);
  const crop = device ? deviceCrop(device) : null;
  const area = cropToPixels(crop, drawn.size);
  const view = `${area.x} ${area.y} ${area.width} ${area.height}`;
  return `<svg width="${element.width}" height="${element.height}" viewBox="${view}" preserveAspectRatio="none" overflow="hidden"><use href="#${drawn.id}"/></svg>`;
};

const tableCellFill = (
  element: TableElement,
  cell: TableElement["cells"][number][number] | undefined,
  rowIndex: number
): string | null => {
  if (cell?.fill !== undefined) {
    return cell.fill;
  }
  if (element.header && rowIndex === 0) {
    return element.headerFill;
  }
  if (rowIndex > 0 && rowIndex % 2 === 0) {
    return element.stripeFill;
  }
  return element.fill;
};

const tableCellTextSvg = (
  element: TableElement,
  cell: TableElement["cells"][number][number] | undefined,
  box: { height: number; width: number; x: number; y: number },
  isHeader: boolean,
  fonts: FontMap,
  family: string
): string => {
  const text = cell?.text ?? "";
  if (!text) {
    return "";
  }
  const color = cell?.color ?? (isHeader ? element.headerColor : element.color);
  const weight = cell?.weight ?? (isHeader ? 700 : element.weight);
  const italic = cell?.italic ?? element.italic;
  const align = cell?.align ?? element.align;
  const placed = alignedX(align, box.width, element.padding);
  const ty = box.y + element.padding + element.fontSize;
  const face = faceOf(element.fontId, weight, italic, fonts);
  if (face) {
    // A face that breaks even glyph by glyph falls back to <text> below
    try {
      const width = lineWidth(face, text, element.fontSize);
      let tx = box.x + element.padding;
      if (align === "center") {
        tx = box.x + box.width / 2 - width / 2;
      } else if (align === "right") {
        tx = box.x + box.width - element.padding - width;
      }
      const d = linePathData(face, text, tx, ty, element.fontSize);
      return d ? `<path d="${svgAttr(d)}" fill="${svgAttr(color)}"/>` : "";
    } catch {
      // Drawn as <text> below
    }
  }
  const style = `font-family: ${family}; font-size: ${element.fontSize}px; font-weight: ${weight}; font-style: ${italic ? "italic" : "normal"};`;
  return `<text x="${box.x + placed.x}" y="${ty}" text-anchor="${placed.anchor}" fill="${svgAttr(color)}" style="${svgAttr(style)}">${escapeXml(text)}</text>`;
};

const tableSvg = (element: TableElement, fonts: FontMap): string => {
  const colSum = element.columns.reduce((sum, value) => sum + value, 0);
  const rowSum = element.rows.reduce((sum, value) => sum + value, 0);
  const font = getFont(element.fontId);
  const family = `${cssFamily(font)}, ${FALLBACK_FAMILIES[font.category]}`;
  const parts: string[] = [];
  let y = 0;
  for (const [rowIndex, rowShare] of element.rows.entries()) {
    const height = (rowShare / rowSum) * element.height;
    let x = 0;
    const row = element.cells[rowIndex] ?? [];
    for (const [colIndex, colShare] of element.columns.entries()) {
      const width = (colShare / colSum) * element.width;
      const cell = row[colIndex];
      const isHeader = Boolean(element.header && rowIndex === 0);
      const fill = tableCellFill(element, cell, rowIndex);
      if (fill && !isNonePaint(fill)) {
        parts.push(
          `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${svgAttr(fill)}"/>`
        );
      }
      parts.push(
        tableCellTextSvg(
          element,
          cell,
          { height, width, x, y },
          isHeader,
          fonts,
          family
        )
      );
      x += width;
    }
    y += height;
  }
  if (element.borderWidth > 0 && element.borders !== "none") {
    parts.push(
      `<rect x="0" y="0" width="${element.width}" height="${element.height}" fill="none" stroke="${svgAttr(element.borderColor)}" stroke-width="${element.borderWidth}"/>`
    );
  }
  return parts.join("");
};

const elementSvg = (
  element: DesignElement,
  pictures: ReadonlyMap<string, SharedPicture>,
  mockups: ReadonlyMap<string, MockupComposite>,
  fonts: FontMap
): string => {
  if (drawsNothing(element)) {
    return "";
  }
  let inner = "";
  switch (element.type) {
    case "rect":
    case "ellipse": {
      inner = boxSvg(element);
      break;
    }
    case "line":
    case "arrow": {
      inner = lineSvg(element);
      break;
    }
    case "text": {
      inner = textSvg(element, fonts);
      break;
    }
    case "image":
    case "frame": {
      const image = framedImage(element);
      inner = image
        ? imageSvg(image, pictures)
        : `<rect width="${element.width}" height="${element.height}" fill="none" stroke="#999" stroke-dasharray="8 6"/>`;
      break;
    }
    case "graphic": {
      inner = graphicSvg(element);
      break;
    }
    case "table": {
      inner = tableSvg(element, fonts);
      break;
    }
    case "mockup": {
      inner = mockupSvg(element, mockups);
      break;
    }
    default: {
      inner = "";
    }
  }
  return wrapGroup(element, inner);
};

// `mockups` holds each visible mockup's composite, by element id
// (renderPageMockups)
const pageDocumentSvg = (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage>,
  mockups: ReadonlyMap<string, MockupComposite>,
  fonts: FontMap
): string => {
  const size = { height: document.height, width: document.width };
  const pictures = pagePictures(document, images);
  const body = [
    pageDefs(pictures.values(), mockups.values()),
    backgroundSvg(document.background, size),
    ...document.elements.map((element) =>
      elementSvg(element, pictures, mockups, fonts)
    ),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">${body}</svg>`;
};

// Reads a device's art by its path on the site (/mockup-files/…)
type ReadDeviceFile = (file: string) => Promise<Uint8Array>;

// Composites run two at a time. Each holds a device's layers and a picture
// decoded (tens of MB at the art's full size) and keeps a core busy in a JS
// loop, so more at once only adds memory on a hosted worker, not speed.
const MOCKUP_CONCURRENCY = 2;

// One composite the page needs, shared by every mockup that shows the same
// device, picture and crop
interface MockupJob {
  // Its composite's id in the page's SVG
  id: string;
  device: DeviceMockup;
  picture: PageImage | null;
  crop: ImageCrop | null;
  // The largest any of its mockups is drawn (mockupRasterSize)
  size: Size;
  // Its mockups, in page order
  elements: MockupElement[];
}

const larger = (a: Size, b: Size): Size => ({
  height: Math.max(a.height, b.height),
  width: Math.max(a.width, b.width),
});

// Names a mockup in an export error, as get_design lists it
const mockupLabel = (element: MockupElement): string =>
  element.name
    ? `Mockup ${element.id} (${JSON.stringify(element.name)})`
    : `Mockup ${element.id}`;

// The page's drawn mockups (visible and not fully transparent) of known
// devices, grouped into the composites they need, a device's together so its
// layers can go once it's drawn. Throws for a mockup whose picture wasn't
// read (storage failed, or the asset is gone): exporting it would show an
// empty screen instead.
const mockupJobs = (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage>
): MockupJob[] => {
  const jobs = new Map<string, MockupJob>();
  for (const element of document.elements) {
    if (element.type !== "mockup" || drawsNothing(element)) {
      continue;
    }
    const device = findDevice(element.deviceId);
    if (!device) {
      continue;
    }
    const picture = element.assetId ? images.get(element.assetId) : null;
    if (picture === undefined) {
      throw new Error(
        `${mockupLabel(element)}: its picture (asset ${element.assetId}) couldn't be read from storage, or is gone. Export again, or replace or remove the picture.`
      );
    }
    const size = mockupRasterSize(
      device.size,
      fullPhotoSize(element, deviceCrop(device))
    );
    const key = JSON.stringify([device.id, element.assetId, element.crop]);
    const job = jobs.get(key);
    if (job) {
      job.size = larger(job.size, size);
      job.elements.push(element);
      continue;
    }
    jobs.set(key, {
      crop: element.crop,
      device,
      elements: [element],
      id: `mockup-${jobs.size}`,
      picture,
      size,
    });
  }
  return [...jobs.values()].toSorted((a, b) =>
    a.device.id.localeCompare(b.device.id)
  );
};

interface DeviceLayerShare {
  size: Size;
  jobsLeft: number;
  layers: Promise<DeviceLayers> | null;
}

// Each device's layers for one export: read and decoded once, at the
// largest size its composites need, and let go after its last composite.
// Nothing outlives the export.
const deviceLayerLoader = (
  jobs: readonly MockupJob[],
  readDeviceFile: ReadDeviceFile
) => {
  const shares = new Map<string, DeviceLayerShare>();
  for (const { device, size } of jobs) {
    const share = shares.get(device.id);
    if (share) {
      share.size = larger(share.size, size);
      share.jobsLeft += 1;
    } else {
      shares.set(device.id, { jobsLeft: 1, layers: null, size });
    }
  }
  const shareOf = (device: DeviceMockup): DeviceLayerShare => {
    const share = shares.get(device.id);
    if (!share) {
      throw new Error(`No mockup job uses device ${device.id}`);
    }
    return share;
  };
  return {
    // Layers at the job's size, shrunk from the shared ones when it's drawn
    // smaller than another mockup of the device
    acquire: async (job: MockupJob): Promise<DeviceLayers> => {
      const share = shareOf(job.device);
      share.layers ??= readDeviceLayers(job.device, readDeviceFile, share.size);
      return resizeLayers(await share.layers, job.size);
    },
    release: (job: MockupJob) => {
      const share = shareOf(job.device);
      share.jobsLeft -= 1;
      if (share.jobsLeft === 0) {
        share.layers = null;
      }
    },
  };
};

// Runs `run` over `items`, at most `limit` at a time. After a run throws,
// no more start; the first error is thrown once the running ones finish, so
// no composite outlives the export.
const forEachLimited = async <T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>
): Promise<void> => {
  const queue = [...items];
  const errors: unknown[] = [];
  const worker = async (): Promise<void> => {
    const item = errors.length > 0 ? undefined : queue.shift();
    if (item === undefined) {
      return;
    }
    try {
      await run(item);
    } catch (error) {
      errors.push(error);
      return;
    }
    await worker();
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, worker)
  );
  if (errors.length > 0) {
    throw errors[0];
  }
};

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// Why a mockup with a picture couldn't be drawn, naming its first element
const mockupJobError = (
  job: MockupJob,
  stage: "art" | "draw",
  error: unknown
): Error => {
  const [first] = job.elements;
  const label = first ? mockupLabel(first) : "A mockup";
  const others =
    job.elements.length > 1 ? ` (and ${job.elements.length - 1} more)` : "";
  if (stage === "art") {
    return new Error(
      `${label}${others}: the ${job.device.label} device art couldn't be read (${reasonOf(error)}). Try exporting again.`,
      { cause: error }
    );
  }
  if (error instanceof UnreadablePictureError) {
    return new Error(
      `${label}${others}: its picture couldn't be decoded (${reasonOf(error.cause)}). Replace or remove the picture, then export again.`,
      { cause: error }
    );
  }
  return new Error(
    `${label}${others}: it couldn't be drawn (${reasonOf(error)})`,
    { cause: error }
  );
};

// Draws the page's visible mockups with their pictures, as the editor's
// downloads do. A mockup with a picture that can't be drawn (its picture or
// its device art unreadable) fails the export with an error naming it,
// rather than shipping an empty screen or a grey box. An empty mockup whose
// device can't be drawn is left out and shows as a grey box, as are all of
// them when no `readDeviceFile` is given.
const renderPageMockups = async (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage>,
  readDeviceFile?: ReadDeviceFile
): Promise<Map<string, MockupComposite>> => {
  const drawn = new Map<string, MockupComposite>();
  if (!readDeviceFile) {
    return drawn;
  }
  const jobs = mockupJobs(document, images);
  const loader = deviceLayerLoader(jobs, readDeviceFile);
  await forEachLimited(jobs, MOCKUP_CONCURRENCY, async (job) => {
    let stage: "art" | "draw" = "art";
    try {
      const layers = await loader.acquire(job);
      stage = "draw";
      const png = await renderMockupPng({
        crop: job.crop,
        device: job.device,
        layers,
        photo: job.picture ? Buffer.from(job.picture.bytes) : null,
      });
      const composite: MockupComposite = {
        id: job.id,
        png,
        size: pngSize(png),
      };
      for (const element of job.elements) {
        drawn.set(element.id, composite);
      }
    } catch (error) {
      if (job.picture) {
        throw mockupJobError(job, stage, error);
      }
      // An empty mockup whose device can't be drawn: a grey box
    } finally {
      loader.release(job);
    }
  });
  return drawn;
};

export const renderPagePng = async (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage> = new Map(),
  readDeviceFile?: ReadDeviceFile
): Promise<Uint8Array> => {
  const [mockups, fonts] = await Promise.all([
    renderPageMockups(document, images, readDeviceFile),
    loadDocumentFonts(document),
  ]);
  const svg = pageDocumentSvg(document, images, mockups, fonts);
  return new Uint8Array(
    await sharp(Buffer.from(svg))
      .resize(document.width, document.height, { fit: "fill" })
      .png()
      .toBuffer()
  );
};
