import sharp from "sharp";

import { isNonePaint } from "@/lib/document/color";
import type { Size } from "@/lib/document/geometry";
import type {
  Background,
  DesignDocument,
  DesignElement,
  GraphicElement,
  ImageElement,
  LinearElement,
  TableElement,
  TextElement,
} from "@/lib/document/schema";
import { FALLBACK_FAMILIES, cssFamily, getFont } from "@/lib/fonts/catalog";
import { artTransform, outlineReach } from "@/lib/graphics/draw";
import { paletteColor } from "@/lib/graphics/paint";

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

const wrapGroup = (element: DesignElement, inner: string): string => {
  const rotate =
    element.rotation === 0
      ? ""
      : ` rotate(${element.rotation} ${element.x} ${element.y})`;
  const opacity = element.opacity === 1 ? "" : ` opacity="${element.opacity}"`;
  return `<g transform="translate(${element.x} ${element.y})${rotate}"${opacity}>${inner}</g>`;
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

const wrapLines = (element: TextElement): string[] => {
  const display = element.uppercase ? element.text.toUpperCase() : element.text;
  const glyph = element.fontSize * (AVERAGE_GLYPH_EM + element.letterSpacingEm);
  const maxWidth = Math.max(glyph, element.width);
  const lines: string[] = [];
  for (const paragraph of display.split("\n")) {
    if (paragraph === "") {
      lines.push("");
      continue;
    }
    const words = paragraph.split(/\s+/u);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (next.length * glyph > maxWidth && line) {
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

const textSvg = (element: TextElement): string => {
  const font = getFont(element.fontId);
  const family = `${cssFamily(font)}, ${FALLBACK_FAMILIES[font.category]}`;
  const lines = wrapLines(element);
  const lineHeight = element.fontSize * element.lineHeight;
  const { anchor, x } = alignedX(element.align, element.width, 0);
  const stroke = element.stroke
    ? ` stroke="${svgAttr(element.stroke.color)}" stroke-width="${element.stroke.widthEm * element.fontSize}" paint-order="stroke fill"`
    : "";
  const shadow = element.shadow
    ? ` filter="drop-shadow(${element.shadow.offsetXEm * element.fontSize}px ${element.shadow.offsetYEm * element.fontSize}px ${element.shadow.blurEm * element.fontSize}px ${svgAttr(element.shadow.color)})"`
    : "";
  const style = `font-family: ${family}; font-size: ${element.fontSize}px; font-weight: ${element.weight}; font-style: ${element.italic ? "italic" : "normal"}; letter-spacing: ${element.letterSpacingEm}em;`;
  const tspans = lines
    .map((line, index) => {
      const dy = index === 0 ? element.fontSize : lineHeight;
      return `<tspan x="${x}" dy="${dy}">${escapeXml(line)}</tspan>`;
    })
    .join("");
  const highlight = element.highlight
    ? `<rect x="${-element.highlight.paddingEm * element.fontSize}" y="${-element.highlight.paddingEm * element.fontSize}" width="${element.width + element.highlight.paddingEm * element.fontSize * 2}" height="${lines.length * lineHeight + element.highlight.paddingEm * element.fontSize * 2}" rx="${element.highlight.radiusEm * element.fontSize}" fill="${svgAttr(element.highlight.color)}"/>`
    : "";
  return `${highlight}<text fill="${svgAttr(element.fill)}" text-anchor="${anchor}" style="${svgAttr(style)}"${stroke}${shadow}>${tspans}</text>`;
};

const imageSvg = (
  element: ImageElement,
  images: ReadonlyMap<string, PageImage>
): string => {
  const image = images.get(element.assetId);
  if (!image) {
    return `<rect width="${element.width}" height="${element.height}" fill="#e5e5e5"/>`;
  }
  const href = dataUri(image);
  const radius =
    element.cornerRadius > 0
      ? ` clip-path="inset(0 round ${element.cornerRadius})"`
      : "";
  let x = 0;
  let y = 0;
  let { width } = element;
  let { height } = element;
  if (element.crop) {
    width = element.width / element.crop.width;
    height = element.height / element.crop.height;
    x = -element.crop.x * width;
    y = -element.crop.y * height;
  }
  const scaleX = element.flipX ? -1 : 1;
  const scaleY = element.flipY ? -1 : 1;
  const flip =
    scaleX === 1 && scaleY === 1
      ? ""
      : ` transform="translate(${element.flipX ? element.width : 0} ${element.flipY ? element.height : 0}) scale(${scaleX} ${scaleY})"`;
  if (element.crop) {
    return `<svg width="${element.width}" height="${element.height}"${radius}${flip}><image href="${href}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/></svg>`;
  }
  return `<image href="${href}" width="${element.width}" height="${element.height}" preserveAspectRatio="none"${radius}${flip}/>`;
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

const tableSvg = (element: TableElement): string => {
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
      const text = cell?.text ?? "";
      if (text) {
        const color =
          cell?.color ?? (isHeader ? element.headerColor : element.color);
        const weight = cell?.weight ?? (isHeader ? 700 : element.weight);
        const align = cell?.align ?? element.align;
        const placed = alignedX(align, width, element.padding);
        const ty = y + element.padding + element.fontSize;
        parts.push(
          `<text x="${x + placed.x}" y="${ty}" text-anchor="${placed.anchor}" fill="${svgAttr(color)}" style="${svgAttr(`font-family: ${family}; font-size: ${element.fontSize}px; font-weight: ${weight};`)}">${escapeXml(text)}</text>`
        );
      }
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
  images: ReadonlyMap<string, PageImage>
): string => {
  if (!element.visible) {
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
      inner = textSvg(element);
      break;
    }
    case "image": {
      inner = imageSvg(element, images);
      break;
    }
    case "frame": {
      const { assetId } = element;
      inner = assetId
        ? imageSvg(
            { ...element, assetId, cornerRadius: 0, type: "image" },
            images
          )
        : `<rect width="${element.width}" height="${element.height}" fill="none" stroke="#999" stroke-dasharray="8 6"/>`;
      break;
    }
    case "graphic": {
      inner = graphicSvg(element);
      break;
    }
    case "table": {
      inner = tableSvg(element);
      break;
    }
    default: {
      inner = "";
    }
  }
  return wrapGroup(element, inner);
};

export const pageDocumentSvg = (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage> = new Map()
): string => {
  const size = { height: document.height, width: document.width };
  const body = [
    backgroundSvg(document.background, size),
    ...document.elements.map((element) => elementSvg(element, images)),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">${body}</svg>`;
};

export const renderPagePng = async (
  document: DesignDocument,
  images: ReadonlyMap<string, PageImage> = new Map()
): Promise<Uint8Array> => {
  const svg = pageDocumentSvg(document, images);
  return new Uint8Array(
    await sharp(Buffer.from(svg))
      .resize(document.width, document.height, { fit: "fill" })
      .png()
      .toBuffer()
  );
};
