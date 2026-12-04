import type { TableElement, TextAlign } from "@/lib/document/schema";
import {
  FALLBACK_FAMILIES,
  cssFamily,
  getFont,
  nearestWeight,
} from "@/lib/fonts/catalog";
import type { FontRequest } from "@/lib/fonts/loader";
import {
  borderStyleOf,
  columnWidths,
  rowHeights,
  trackEdges,
  verticalAlignOf,
} from "@/lib/table/ops";
import type { CellRef } from "@/lib/table/ops";
import { canvasFont } from "@/lib/text/canvas";
import type { FontReady } from "@/lib/text/element-layout";
import { layoutText } from "@/lib/text/layout";
import type { Measurer, TextLayout, TextStyle } from "@/lib/text/layout";

// How a table draws, outside Konva: its cells' boxes, colours and laid out
// text, and the lines of its grid. Measuring is passed in, so this runs
// without a canvas too.

// Header cells are bold unless they set a weight of their own
const HEADER_WEIGHT = 700;

// What one cell draws with, after its own overrides, the header and the
// banded rows
export interface CellStyle {
  align: TextAlign;
  color: string;
  fill: string | null;
  italic: boolean;
  weight: number;
}

export const cellStyleOf = (
  table: TableElement,
  { column, row }: CellRef
): CellStyle => {
  const cell = table.cells[row]?.[column];
  const isHeader = table.header && row === 0;
  // Body rows count from the first row under the header
  const bodyRow = table.header ? row - 1 : row;
  const banded = !isHeader && bodyRow % 2 === 1 && table.stripeFill !== null;
  let { fill } = table;
  if (isHeader) {
    fill = table.headerFill;
  } else if (banded) {
    fill = table.stripeFill;
  }
  return {
    align: cell?.align ?? table.align,
    color: cell?.color ?? (isHeader ? table.headerColor : table.color),
    fill: cell?.fill === undefined ? fill : cell.fill,
    italic: cell?.italic ?? table.italic,
    weight: cell?.weight ?? (isHeader ? HEADER_WEIGHT : table.weight),
  };
};

// The face a cell's text needs
const fontRequestOf = (
  table: TableElement,
  style: CellStyle,
  text: string
): FontRequest => {
  const font = getFont(table.fontId);
  return {
    fontId: font.id,
    italic: style.italic && font.italic,
    text,
    weight: nearestWeight(font, style.weight),
  };
};

// Every face the table draws with, once each
export const tableFontRequests = (table: TableElement): FontRequest[] => {
  const byFace = new Map<string, FontRequest>();
  for (const [row, cells] of table.cells.entries()) {
    for (const [column, cell] of cells.entries()) {
      const request = fontRequestOf(
        table,
        cellStyleOf(table, { column, row }),
        cell.text
      );
      const key = `${request.weight}:${request.italic}`;
      const known = byFace.get(key);
      byFace.set(
        key,
        known ? { ...known, text: known.text + request.text } : request
      );
    }
  }
  return [...byFace.values()];
};

const textStyleOf = (
  table: TableElement,
  style: CellStyle,
  isReady: FontReady
): TextStyle => {
  const font = getFont(table.fontId);
  const request = fontRequestOf(table, style, "");
  return {
    font: canvasFont({
      family: isReady(request)
        ? cssFamily(font)
        : FALLBACK_FAMILIES[font.category],
      fontSize: table.fontSize,
      italic: request.italic,
      weight: request.weight,
    }),
    fontSize: table.fontSize,
    letterSpacing: 0,
  };
};

export interface LaidOutCell extends CellRef {
  // The cell's box in the table's frame
  x: number;
  y: number;
  width: number;
  height: number;
  style: CellStyle;
  // The text, laid out to wrap inside the padding
  text: TextLayout;
  // Where the text's top-left corner sits in the table's frame
  textX: number;
  textY: number;
}

export interface TableLayout {
  cells: LaidOutCell[];
  // Each column's left edge and the last one's right edge
  columnEdges: number[];
  rowEdges: number[];
  // How tall each row has to be to fit its text
  neededRows: number[];
}

const VERTICAL_SHARE = { bottom: 1, middle: 0.5, top: 0 } as const;

export const layoutTable = (
  table: TableElement,
  measurer: Measurer,
  isReady: FontReady
): TableLayout => {
  const widths = columnWidths(table);
  const heights = rowHeights(table);
  const columnEdges = trackEdges(widths);
  const rowEdges = trackEdges(heights);
  const { padding } = table;
  const share = VERTICAL_SHARE[verticalAlignOf(table)];
  const neededRows = heights.map(() => 0);
  const cells: LaidOutCell[] = [];

  for (const [row, items] of table.cells.entries()) {
    for (const [column, cell] of items.entries()) {
      const ref = { column, row };
      const style = cellStyleOf(table, ref);
      const width = widths[column] ?? 0;
      const height = heights[row] ?? 0;
      const textStyle = textStyleOf(table, style, isReady);
      const text = layoutText(
        [{ style: textStyle, text: cell.text }],
        {
          align: style.align,
          lineHeight: table.lineHeight,
          strut: textStyle,
          width: Math.max(1, width - padding * 2),
        },
        measurer
      );
      neededRows[row] = Math.max(
        neededRows[row] ?? 0,
        text.height + padding * 2
      );
      const x = columnEdges[column] ?? 0;
      const y = rowEdges[row] ?? 0;
      cells.push({
        ...ref,
        height,
        style,
        text,
        textX: x + padding,
        textY:
          y + padding + Math.max(0, height - padding * 2 - text.height) * share,
        width,
        x,
        y,
      });
    }
  }
  return { cells, columnEdges, neededRows, rowEdges };
};

export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

// The lines the table's border style draws, in its frame. Outer lines sit
// inside the box (by half their width), so the drawing stays within the
// table's bounds.
export const tableGridLines = (
  table: TableElement,
  columnEdges: readonly number[],
  rowEdges: readonly number[]
): GridLine[] => {
  const style = borderStyleOf(table);
  if (style === "none" || table.borderWidth <= 0) {
    return [];
  }
  const inset = table.borderWidth / 2;
  const { height, width } = table;
  const left = inset;
  const right = width - inset;
  const top = inset;
  const bottom = height - inset;
  const innerColumns = columnEdges.slice(1, -1);
  const innerRows = rowEdges.slice(1, -1);
  const horizontal = (y: number): GridLine => ({
    x1: left,
    x2: right,
    y1: y,
    y2: y,
  });
  const vertical = (x: number): GridLine => ({
    x1: x,
    x2: x,
    y1: top,
    y2: bottom,
  });
  const outer = [
    horizontal(top),
    horizontal(bottom),
    vertical(left),
    vertical(right),
  ];
  switch (style) {
    case "outer": {
      return outer;
    }
    case "inner": {
      return [...innerRows.map(horizontal), ...innerColumns.map(vertical)];
    }
    case "horizontal": {
      return [
        horizontal(top),
        ...innerRows.map(horizontal),
        horizontal(bottom),
      ];
    }
    default: {
      return [
        ...outer,
        ...innerRows.map(horizontal),
        ...innerColumns.map(vertical),
      ];
    }
  }
};
