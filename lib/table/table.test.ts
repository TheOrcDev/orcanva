import { describe, expect, it } from "vitest";

import { elementData } from "@/lib/document/element-input";
import { createDocument, createTableElement } from "@/lib/document/factories";
import { migrateDocument } from "@/lib/document/migrate";
import { documentColors } from "@/lib/document/palette";
import {
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  elementSchema,
  parseElement,
} from "@/lib/document/schema";
import type { TableElement } from "@/lib/document/schema";
import { bakeTableTransform } from "@/lib/editor/bake";
import { resizeDocument } from "@/lib/editor/document-ops";
import {
  cellStyleOf,
  layoutTable,
  tableFontRequests,
  tableGridLines,
} from "@/lib/table/layout";
import {
  TABLE_LOOKS,
  applyTableLook,
  borderStyleOf,
  cellAt,
  columnWidths,
  distributeTracks,
  dragTrackEdge,
  fitRows,
  insertColumn,
  insertRow,
  moveTrackEdge,
  removeColumn,
  removeRow,
  resizeGrid,
  rowHeights,
  setTrackSize,
  stepCell,
  updateCell,
} from "@/lib/table/ops";
import type { Measurer } from "@/lib/text/layout";

const PAGE = { height: 720, width: 1280 };

// A 3 × 3 table at a known size: columns 100 wide, rows 40 tall
const table = (patch: Partial<TableElement> = {}): TableElement => ({
  ...createTableElement(PAGE),
  height: 120,
  width: 300,
  x: 10,
  y: 20,
  ...patch,
});

// Every character is half the font size wide
const measure: Measurer = {
  fontBox: (style) => ({
    ascent: style.fontSize * 0.8,
    descent: style.fontSize * 0.2,
  }),
  width: (text, style) => [...text].length * style.fontSize * 0.5,
};
const ready = () => true;

describe("table schema", () => {
  it("accepts a table from the factory, with the header written in", () => {
    const element = createTableElement(PAGE, { columns: 4, rows: 2 });
    expect(elementSchema.parse(element)).toEqual(element);
    expect(element.cells).toHaveLength(2);
    expect(element.cells[0]?.map((cell) => cell.text)).toEqual([
      "Heading 1",
      "Heading 2",
      "Heading 3",
      "Heading 4",
    ]);
    expect(element.cells[1]?.every((cell) => cell.text === "")).toBe(true);
  });

  it("lands centred, within the page, with sizes clamped to the limits", () => {
    const element = createTableElement(PAGE, { columns: 99, rows: 0 });
    expect(element.columns).toHaveLength(MAX_TABLE_COLUMNS);
    expect(element.rows).toHaveLength(1);
    expect(element.x + element.width / 2).toBeCloseTo(PAGE.width / 2);
    expect(element.y + element.height / 2).toBeCloseTo(PAGE.height / 2);
    expect(element.width).toBeLessThan(PAGE.width);
  });

  it("rejects a table whose cells don't match its rows and columns", () => {
    const element = createTableElement(PAGE);
    expect(
      elementSchema.safeParse({ ...element, cells: element.cells.slice(1) })
        .success
    ).toBe(false);
    expect(
      elementSchema.safeParse({
        ...element,
        cells: element.cells.map((cells) => cells.slice(1)),
      }).success
    ).toBe(false);
    expect(
      elementSchema.safeParse({
        ...element,
        rows: Array.from({ length: MAX_TABLE_ROWS + 1 }, () => 1),
      }).success
    ).toBe(false);
  });

  it("keeps cell fields and border styles newer code adds", () => {
    const element = createTableElement(PAGE, { columns: 1, rows: 1 });
    const raw = {
      ...element,
      borders: "dashed",
      cells: [[{ glow: "#ff0000", text: "Hi" }]],
      future: true,
    };
    const parsed = parseElement(raw);
    expect(parsed?.type).toBe("table");
    expect(parsed && "future" in parsed).toBe(true);
    if (parsed?.type !== "table") {
      throw new Error("Expected a table");
    }
    expect(parsed.cells[0]?.[0]).toEqual({ glow: "#ff0000", text: "Hi" });
    // A style it doesn't know draws as every line
    expect(borderStyleOf(parsed)).toBe("all");
  });

  it("goes through the changes route's element check", () => {
    const element = createTableElement(PAGE);
    expect(elementData.safeParse(element).success).toBe(true);
  });

  it("opens documents with tables, and older ones as they were", () => {
    const element = createTableElement(PAGE);
    const document = { ...createDocument(PAGE), elements: [element] };
    expect(migrateDocument(document).elements).toEqual([element]);
    // Saved before pages, a table still opens
    expect(migrateDocument({ ...document, version: 1 }).elements[0]?.type).toBe(
      "table"
    );
    // A broken table is left out, not the whole design
    const broken = { ...element, cells: [] };
    expect(
      migrateDocument({ ...document, elements: [broken] }).elements
    ).toEqual([]);
    // A document from before tables is unchanged
    const plain = createDocument(PAGE);
    expect(migrateDocument(plain)).toEqual(plain);
  });
});

describe("table sizes", () => {
  it("shares the box between columns and rows", () => {
    const element = table({ columns: [2, 1, 1] });
    expect(columnWidths(element)).toEqual([150, 75, 75]);
    expect(rowHeights(element)).toEqual([40, 40, 40]);
  });

  it("finds the cell under a point in the table's frame", () => {
    const element = table();
    expect(cellAt(element, { x: 5, y: 5 })).toEqual({ column: 0, row: 0 });
    expect(cellAt(element, { x: 150, y: 85 })).toEqual({ column: 1, row: 2 });
    expect(cellAt(element, { x: 300, y: 120 })).toEqual({
      column: 2,
      row: 2,
    });
    expect(cellAt(element, { x: -1, y: 5 })).toBeNull();
    expect(cellAt(element, { x: 5, y: 121 })).toBeNull();
  });

  it("sets one column's width, the table growing by the difference", () => {
    const next = setTrackSize(table(), "columns", 1, 160);
    expect(columnWidths(next)).toEqual([100, 160, 100]);
    expect(next.width).toBe(360);
    expect(setTrackSize(table(), "rows", 0, 2).rows[0]).toBe(8);
  });

  it("moves a line between columns, keeping the table's width", () => {
    const next = moveTrackEdge(table(), "columns", 0, 30);
    expect(columnWidths(next)).toEqual([130, 70, 100]);
    expect(next.width).toBe(300);
    // Each side keeps its minimum
    const limited = moveTrackEdge(table(), "rows", 1, -100, [0, 30, 0]);
    expect(rowHeights(limited)).toEqual([40, 30, 50]);
  });

  it("drags a line under a row to resize that row and the table", () => {
    const next = dragTrackEdge(table(), "rows", 1, 25);
    expect(rowHeights(next)).toEqual([40, 65, 40]);
    expect(next.height).toBe(145);
    // Not below what its text needs
    const limited = dragTrackEdge(table(), "rows", 0, -30, [36, 0, 0]);
    expect(rowHeights(limited)).toEqual([36, 40, 40]);
    // Between columns it trades width
    expect(dragTrackEdge(table(), "columns", 0, 30).width).toBe(300);
  });

  it("evens out columns and rows", () => {
    const uneven = table({ columns: [3, 1, 1], rows: [1, 2, 1] });
    expect(columnWidths(distributeTracks(uneven, "columns"))).toEqual([
      100, 100, 100,
    ]);
    expect(rowHeights(distributeTracks(uneven, "rows"))).toEqual([40, 40, 40]);
    const even = table();
    expect(distributeTracks(even, "columns")).toBe(even);
  });

  it("grows rows that are shorter than their text and leaves the rest", () => {
    const element = table();
    const fitted = fitRows(element, [30, 70, 40]);
    expect(rowHeights(fitted)).toEqual([40, 70, 40]);
    expect(fitted.height).toBe(150);
    expect(fitRows(element, [10, 20, 40])).toBe(element);
  });
});

describe("table rows and columns", () => {
  it("adds a row as tall as its neighbour, growing the table", () => {
    const next = insertRow(table(), 1);
    expect(next.cells).toHaveLength(4);
    expect(next.cells[1]?.every((cell) => cell.text === "")).toBe(true);
    expect(next.height).toBe(160);
    expect(elementSchema.safeParse(next).success).toBe(true);
  });

  it("adds a column within the table's width", () => {
    const next = insertColumn(table(), 0);
    expect(next.width).toBe(300);
    expect(columnWidths(next)).toEqual([75, 75, 75, 75]);
    expect(next.cells[0]?.[1]?.text).toBe("Heading 1");
    expect(elementSchema.safeParse(next).success).toBe(true);
  });

  it("removes rows and columns but never the last one", () => {
    const fewer = removeColumn(removeRow(table(), 0), 2);
    expect(fewer.cells).toHaveLength(2);
    expect(fewer.cells[0]).toHaveLength(2);
    expect(fewer.height).toBe(80);
    expect(fewer.width).toBe(300);
    const single = resizeGrid(table(), 1, 1);
    expect(removeRow(single, 0)).toBe(single);
    expect(removeColumn(single, 0)).toBe(single);
  });

  it("resizes the grid to a size within the limits", () => {
    const next = resizeGrid(table(), 5, 2);
    expect(next.rows).toHaveLength(5);
    expect(next.columns).toHaveLength(2);
    expect(elementSchema.safeParse(next).success).toBe(true);
    const capped = resizeGrid(table(), 100, 100);
    expect(capped.rows).toHaveLength(MAX_TABLE_ROWS);
    expect(capped.columns).toHaveLength(MAX_TABLE_COLUMNS);
  });

  it("steps through cells across, then down", () => {
    const element = table();
    expect(stepCell(element, { column: 2, row: 0 }, 1)).toEqual({
      column: 0,
      row: 1,
    });
    expect(stepCell(element, { column: 0, row: 1 }, -1)).toEqual({
      column: 2,
      row: 0,
    });
    expect(stepCell(element, { column: 2, row: 2 }, 1)).toBeNull();
  });
});

describe("table cell styles", () => {
  it("sets and clears a cell's own styles", () => {
    const element = table();
    const styled = updateCell(
      element,
      { column: 1, row: 1 },
      {
        fill: "#ff0000",
        weight: 700,
      }
    );
    expect(styled.cells[1]?.[1]).toEqual({
      fill: "#ff0000",
      text: "",
      weight: 700,
    });
    const cleared = updateCell(
      styled,
      { column: 1, row: 1 },
      {
        fill: undefined,
      }
    );
    expect(cleared.cells[1]?.[1]).toEqual({ text: "", weight: 700 });
    expect(updateCell(cleared, { column: 1, row: 1 }, { weight: 700 })).toBe(
      cleared
    );
    expect(updateCell(element, { column: 9, row: 0 }, { text: "x" })).toBe(
      element
    );
  });

  it("styles the header, banded rows and cell overrides", () => {
    const element = updateCell(
      table({ rows: [1, 1, 1, 1], stripeFill: "#eeeeee" }),
      { column: 0, row: 2 },
      { color: "#00ff00", fill: null }
    );
    const withRow = {
      ...element,
      cells: [...element.cells, element.cells[1] ?? []],
    };
    const header = cellStyleOf(withRow, { column: 0, row: 0 });
    expect(header).toMatchObject({
      color: withRow.headerColor,
      fill: withRow.headerFill,
      weight: 700,
    });
    expect(cellStyleOf(withRow, { column: 0, row: 1 }).fill).toBe(withRow.fill);
    expect(cellStyleOf(withRow, { column: 1, row: 2 }).fill).toBe("#eeeeee");
    // The cell's own see-through fill and colour win over the band
    expect(cellStyleOf(withRow, { column: 0, row: 2 })).toMatchObject({
      color: "#00ff00",
      fill: null,
    });
    const noHeader = { ...withRow, header: false };
    expect(cellStyleOf(noHeader, { column: 0, row: 0 }).weight).toBe(
      noHeader.weight
    );
  });

  it("applies a look over the cells' own colours", () => {
    const styled = updateCell(
      table(),
      { column: 0, row: 1 },
      {
        fill: "#ff0000",
        weight: 700,
      }
    );
    const [, striped] = TABLE_LOOKS;
    if (!striped) {
      throw new Error("Expected a second look");
    }
    const next = applyTableLook(styled, striped);
    expect(next.stripeFill).toBe(striped.style.stripeFill);
    expect(next.cells[1]?.[0]).toEqual({ text: "", weight: 700 });
  });
});

describe("table layout", () => {
  it("wraps cell text inside the padding and says how tall rows must be", () => {
    // 20px type, 10px padding: 280px of room fits 28 characters a line
    const element = updateCell(
      table({
        cells: [[{ text: "" }], [{ text: "" }], [{ text: "" }]],
        columns: [1],
        fontSize: 20,
        lineHeight: 1,
        padding: 10,
        width: 300,
      }),
      { column: 0, row: 1 },
      { text: "x".repeat(60) }
    );
    const layout = layoutTable(element, measure, ready);
    expect(layout.cells).toHaveLength(3);
    const [, tall] = layout.cells;
    expect(tall?.text.lines).toHaveLength(3);
    expect(layout.neededRows[1]).toBe(80);
    expect(layout.neededRows[0]).toBe(40);
    // Middle-aligned: one line of 20 in a 40 tall row sits at its padding
    expect(layout.cells[0]?.textY).toBe(10);
    const top = layoutTable(
      { ...element, rows: [3, 1, 1], verticalAlign: "top" },
      measure,
      ready
    );
    expect(top.cells[0]?.textY).toBe(10);
    const bottom = layoutTable(
      { ...element, rows: [3, 1, 1], verticalAlign: "bottom" },
      measure,
      ready
    );
    // Row 0 is 72 tall: the line ends at its bottom padding
    expect(bottom.cells[0]?.textY).toBeCloseTo(72 - 10 - 20);
  });

  it("draws the lines its border style asks for, inside the box", () => {
    const element = table({ borderWidth: 2 });
    const { columnEdges, rowEdges } = layoutTable(element, measure, ready);
    const count = (borders: string) =>
      tableGridLines({ ...element, borders }, columnEdges, rowEdges).length;
    expect(count("all")).toBe(8);
    expect(count("outer")).toBe(4);
    expect(count("inner")).toBe(4);
    expect(count("horizontal")).toBe(4);
    expect(count("none")).toBe(0);
    expect(
      tableGridLines({ ...element, borderWidth: 0 }, columnEdges, rowEdges)
    ).toEqual([]);
    const [top] = tableGridLines(element, columnEdges, rowEdges);
    expect(top).toEqual({ x1: 1, x2: 299, y1: 1, y2: 1 });
  });

  it("asks for each face its cells use once", () => {
    const element = updateCell(
      table(),
      { column: 0, row: 1 },
      {
        italic: true,
        text: "Hi",
      }
    );
    const requests = tableFontRequests(element);
    const faces = requests.map(
      (request) => `${request.weight}${request.italic}`
    );
    expect(new Set(faces).size).toBe(faces.length);
    expect(requests.length).toBeGreaterThanOrEqual(2);
  });
});

describe("tables across the editor", () => {
  it("scales with the page, type and all", () => {
    const element = table({ borderWidth: 2, fontSize: 20, padding: 10 });
    const document = { ...createDocument(PAGE), elements: [element] };
    const [scaled] = resizeDocument(
      document,
      { height: PAGE.height * 2, width: PAGE.width * 2 },
      true
    ).elements;
    expect(scaled).toMatchObject({
      borderWidth: 4,
      fontSize: 40,
      height: 240,
      padding: 20,
      width: 600,
      x: 20,
      y: 40,
    });
  });

  it("bakes side handles into its box and corners into its type", () => {
    const element = table({ fontSize: 20 });
    const side = bakeTableTransform(
      element,
      { rotation: 0, scaleX: 1, scaleY: 1, x: 10, y: 20 },
      { height: 120, width: 450 }
    );
    expect(side).toMatchObject({ fontSize: 20, height: 120, width: 450 });
    const corner = bakeTableTransform(
      element,
      { rotation: 90, scaleX: 2, scaleY: 2, x: 0, y: 0 },
      { height: 120, width: 300 }
    );
    expect(corner).toMatchObject({
      fontSize: 40,
      height: 240,
      rotation: 90,
      width: 600,
    });
  });

  it("offers the colours a table shows", () => {
    const element = updateCell(
      table(),
      { column: 0, row: 1 },
      {
        fill: "#ff0000",
      }
    );
    const colors = documentColors({
      ...createDocument(PAGE),
      elements: [element],
    });
    expect(colors).toContain("#ff0000");
    expect(colors).toContain(element.borderColor);
  });
});
