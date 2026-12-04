import {
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  TABLE_BORDER_STYLES,
  TABLE_VERTICAL_ALIGNS,
} from "@/lib/document/schema";
import type {
  TableBorderStyle,
  TableCell,
  TableElement,
  TableVerticalAlign,
} from "@/lib/document/schema";

// Table edits, outside the canvas: each takes a table and returns the next
// one (the same object when nothing changes). Columns and rows are shares
// of the table's box; these work in page pixels and store pixels back as the
// shares, so a column's share is its width when it was last set.

// The narrowest column or row a drag or a typed size may leave
export const MIN_TABLE_TRACK = 8;

export type TableAxis = "columns" | "rows";

export interface CellRef {
  row: number;
  column: number;
}

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

// Each track's size in page pixels, from its share of `total`
export const trackSizes = (
  shares: readonly number[],
  total: number
): number[] => {
  const whole = sum(shares);
  return shares.map((share) =>
    whole > 0 ? (share / whole) * total : total / shares.length
  );
};

export const columnWidths = (table: TableElement): number[] =>
  trackSizes(table.columns, table.width);

export const rowHeights = (table: TableElement): number[] =>
  trackSizes(table.rows, table.height);

// Where each track starts, and where the last one ends
export const trackEdges = (sizes: readonly number[]): number[] => {
  const edges = [0];
  for (const size of sizes) {
    edges.push((edges.at(-1) ?? 0) + size);
  }
  return edges;
};

export const borderStyleOf = (table: TableElement): TableBorderStyle =>
  (TABLE_BORDER_STYLES as readonly string[]).includes(table.borders)
    ? (table.borders as TableBorderStyle)
    : "all";

export const verticalAlignOf = (table: TableElement): TableVerticalAlign =>
  (TABLE_VERTICAL_ALIGNS as readonly string[]).includes(table.verticalAlign)
    ? (table.verticalAlign as TableVerticalAlign)
    : "middle";

export const cellOf = (
  table: TableElement,
  { column, row }: CellRef
): TableCell | undefined => table.cells[row]?.[column];

export const hasCell = (table: TableElement, ref: CellRef): boolean =>
  cellOf(table, ref) !== undefined;

// The track an offset falls in, given the tracks' edges
const trackAt = (edges: readonly number[], at: number): number => {
  const index = edges.findIndex((edge, position) => position > 0 && at <= edge);
  return Math.max(0, (index === -1 ? edges.length - 1 : index) - 1);
};

// The cell under a point in the table's own frame (unrotated, from its
// top-left corner), or null outside it
export const cellAt = (
  table: TableElement,
  point: { x: number; y: number }
): CellRef | null => {
  if (
    point.x < 0 ||
    point.y < 0 ||
    point.x > table.width ||
    point.y > table.height
  ) {
    return null;
  }
  return {
    column: trackAt(trackEdges(columnWidths(table)), point.x),
    row: trackAt(trackEdges(rowHeights(table)), point.y),
  };
};

const emptyCell = (): TableCell => ({ text: "" });

// The cell after (or before) `ref`, reading across then down; null past the
// table's ends
export const stepCell = (
  table: TableElement,
  { column, row }: CellRef,
  direction: 1 | -1
): CellRef | null => {
  const columns = table.columns.length;
  const index = row * columns + column + direction;
  if (index < 0 || index >= columns * table.rows.length) {
    return null;
  }
  return { column: index % columns, row: Math.floor(index / columns) };
};

export type CellPatch = Partial<TableCell>;

const isSameValue = (cell: TableCell, patch: CellPatch): boolean =>
  Object.entries(patch).every(([key, value]) =>
    Object.is(cell[key as keyof TableCell], value)
  );

// Sets fields on one cell; `undefined` clears an override back to the
// table's own style
export const updateCell = (
  table: TableElement,
  ref: CellRef,
  patch: CellPatch
): TableElement => {
  const cell = cellOf(table, ref);
  if (!cell || isSameValue(cell, patch)) {
    return table;
  }
  const next = Object.fromEntries(
    Object.entries({ ...cell, ...patch }).filter(
      ([, value]) => value !== undefined
    )
  ) as TableCell;
  return {
    ...table,
    cells: table.cells.map((cells, row) =>
      row === ref.row
        ? cells.map((item, column) => (column === ref.column ? next : item))
        : cells
    ),
  };
};

// Sets fields on every cell (a style for the whole table that cells
// override, say, cleared everywhere)
export const updateAllCells = (
  table: TableElement,
  patch: CellPatch
): TableElement => {
  let next = table;
  for (const [row, cells] of table.cells.entries()) {
    for (const column of cells.keys()) {
      next = updateCell(next, { column, row }, patch);
    }
  }
  return next;
};

// A new row at `index` (0 = above the first), as tall as the row it copies
// its size from; the table grows by it. Header styling stays on the first
// row, whichever row that is.
export const insertRow = (table: TableElement, index: number): TableElement => {
  if (table.rows.length >= MAX_TABLE_ROWS) {
    return table;
  }
  const at = Math.max(0, Math.min(table.rows.length, Math.round(index)));
  const heights = rowHeights(table);
  const size = heights[Math.min(at, heights.length - 1)] ?? MIN_TABLE_TRACK;
  const rows = [...heights];
  rows.splice(at, 0, size);
  const cells = [...table.cells];
  cells.splice(
    at,
    0,
    table.columns.map(() => emptyCell())
  );
  return { ...table, cells, height: table.height + size, rows };
};

export const removeRow = (table: TableElement, index: number): TableElement => {
  if (table.rows.length <= 1 || index < 0 || index >= table.rows.length) {
    return table;
  }
  const heights = rowHeights(table);
  const removed = heights[index] ?? 0;
  return {
    ...table,
    cells: table.cells.filter((_cells, row) => row !== index),
    height: Math.max(MIN_TABLE_TRACK, table.height - removed),
    rows: heights.filter((_height, row) => row !== index),
  };
};

// A new column at `index`, as wide as the average one. The table keeps its
// width: the other columns give up room in proportion, so adding columns
// doesn't push the table off the page.
export const insertColumn = (
  table: TableElement,
  index: number
): TableElement => {
  if (table.columns.length >= MAX_TABLE_COLUMNS) {
    return table;
  }
  const at = Math.max(0, Math.min(table.columns.length, Math.round(index)));
  const count = table.columns.length + 1;
  const share = table.width / count;
  const scale = (table.width - share) / table.width;
  const columns = columnWidths(table).map((width) => width * scale);
  columns.splice(at, 0, share);
  return {
    ...table,
    cells: table.cells.map((cells) => {
      const next = [...cells];
      next.splice(at, 0, emptyCell());
      return next;
    }),
    columns,
  };
};

// The table keeps its width: the other columns share the room
export const removeColumn = (
  table: TableElement,
  index: number
): TableElement => {
  if (table.columns.length <= 1 || index < 0 || index >= table.columns.length) {
    return table;
  }
  return {
    ...table,
    cells: table.cells.map((cells) =>
      cells.filter((_cell, column) => column !== index)
    ),
    columns: columnWidths(table).filter((_width, column) => column !== index),
  };
};

// Adds or removes rows and columns at the end until the table is
// `rows` × `columns` (within the limits)
export const resizeGrid = (
  table: TableElement,
  rows: number,
  columns: number
): TableElement => {
  const wantRows = Math.max(1, Math.min(MAX_TABLE_ROWS, Math.round(rows)));
  const wantColumns = Math.max(
    1,
    Math.min(MAX_TABLE_COLUMNS, Math.round(columns))
  );
  let next = table;
  while (next.rows.length < wantRows) {
    next = insertRow(next, next.rows.length);
  }
  while (next.rows.length > wantRows) {
    next = removeRow(next, next.rows.length - 1);
  }
  while (next.columns.length < wantColumns) {
    next = insertColumn(next, next.columns.length);
  }
  while (next.columns.length > wantColumns) {
    next = removeColumn(next, next.columns.length - 1);
  }
  return next;
};

// Sets one column's width (or row's height) in page pixels; the others keep
// theirs, so the table grows or shrinks by the difference
export const setTrackSize = (
  table: TableElement,
  axis: TableAxis,
  index: number,
  size: number
): TableElement => {
  const sizes = axis === "columns" ? columnWidths(table) : rowHeights(table);
  const current = sizes[index];
  if (current === undefined) {
    return table;
  }
  const next = Math.max(MIN_TABLE_TRACK, size);
  if (Math.abs(next - current) < 1e-6) {
    return table;
  }
  sizes[index] = next;
  return axis === "columns"
    ? { ...table, columns: sizes, width: sum(sizes) }
    : { ...table, height: sum(sizes), rows: sizes };
};

// Moves the line after track `index` by `delta` page pixels, trading room
// between the two tracks on either side of it; the table keeps its size.
// Each keeps at least `min` (or MIN_TABLE_TRACK).
export const moveTrackEdge = (
  table: TableElement,
  axis: TableAxis,
  index: number,
  delta: number,
  min: readonly number[] = []
): TableElement => {
  const sizes = axis === "columns" ? columnWidths(table) : rowHeights(table);
  const before = sizes[index];
  const after = sizes[index + 1];
  if (before === undefined || after === undefined) {
    return table;
  }
  const lowest = Math.max(MIN_TABLE_TRACK, min[index] ?? 0);
  const highest =
    before + after - Math.max(MIN_TABLE_TRACK, min[index + 1] ?? 0);
  if (highest < lowest) {
    return table;
  }
  const nextBefore = Math.min(highest, Math.max(lowest, before + delta));
  sizes[index] = nextBefore;
  sizes[index + 1] = before + after - nextBefore;
  return axis === "columns"
    ? { ...table, columns: sizes }
    : { ...table, rows: sizes };
};

// What dragging the line after track `index` by `delta` does. Between
// columns it trades width, so the table keeps its width. Under a row it
// resizes that row and the table grows or shrinks with it: rows already
// hug their text, so trading height with the next row would rarely have
// room to move. Each keeps at least `min` (or MIN_TABLE_TRACK).
export const dragTrackEdge = (
  table: TableElement,
  axis: TableAxis,
  index: number,
  delta: number,
  min: readonly number[] = []
): TableElement => {
  if (axis === "columns") {
    return moveTrackEdge(table, axis, index, delta, min);
  }
  const height = rowHeights(table)[index];
  if (height === undefined) {
    return table;
  }
  return setTrackSize(
    table,
    "rows",
    index,
    Math.max(min[index] ?? 0, height + delta)
  );
};

// Every column (or row) the same size; the table keeps its size
export const distributeTracks = (
  table: TableElement,
  axis: TableAxis
): TableElement => {
  const tracks = axis === "columns" ? table.columns : table.rows;
  const even = tracks.map(() => 1);
  if (tracks.every((share) => share === tracks[0])) {
    return table;
  }
  return axis === "columns"
    ? { ...table, columns: even }
    : { ...table, rows: even };
};

// Grows each row that's shorter than its text needs (`needed`, page
// pixels) to fit it; the table grows by the difference. Rows taller than
// they need stay as they are.
export const fitRows = (
  table: TableElement,
  needed: readonly number[]
): TableElement => {
  const heights = rowHeights(table);
  let grew = false;
  const rows = heights.map((height, index) => {
    const want = needed[index] ?? 0;
    if (want > height + 0.5) {
      grew = true;
      return want;
    }
    return height;
  });
  return grew ? { ...table, height: sum(rows), rows } : table;
};

// Scales a table's type and spacing with it, as a corner drag or a resized
// page does (its box is scaled by the caller)
export const scaleTableStyle = (
  table: TableElement,
  scale: number
): Pick<TableElement, "borderWidth" | "fontSize" | "padding"> => ({
  borderWidth: Math.min(100, table.borderWidth * scale),
  fontSize: Math.min(4000, Math.max(1, table.fontSize * scale)),
  padding: Math.min(1000, table.padding * scale),
});

// A look for the whole table: colours, lines and the header. Cell fills and
// colours that override the old look are cleared, so the new one shows.
export interface TableLook {
  id: string;
  label: string;
  style: Pick<
    TableElement,
    | "borderColor"
    | "borders"
    | "color"
    | "fill"
    | "header"
    | "headerColor"
    | "headerFill"
    | "stripeFill"
  >;
}

export const TABLE_LOOKS: readonly TableLook[] = [
  {
    id: "classic",
    label: "Classic",
    style: {
      borderColor: "#d4d4d8",
      borders: "all",
      color: "#111111",
      fill: "#ffffff",
      header: true,
      headerColor: "#ffffff",
      headerFill: "#18181b",
      stripeFill: null,
    },
  },
  {
    id: "striped",
    label: "Striped",
    style: {
      borderColor: "#e4e4e7",
      borders: "horizontal",
      color: "#111111",
      fill: "#ffffff",
      header: true,
      headerColor: "#ffffff",
      headerFill: "#2563eb",
      stripeFill: "#eff6ff",
    },
  },
  {
    id: "minimal",
    label: "Minimal",
    style: {
      borderColor: "#a1a1aa",
      borders: "horizontal",
      color: "#111111",
      fill: null,
      header: true,
      headerColor: "#111111",
      headerFill: null,
      stripeFill: null,
    },
  },
  {
    id: "grid",
    label: "Grid",
    style: {
      borderColor: "#111111",
      borders: "all",
      color: "#111111",
      fill: null,
      header: false,
      headerColor: "#111111",
      headerFill: null,
      stripeFill: null,
    },
  },
];

export const applyTableLook = (
  table: TableElement,
  look: TableLook
): TableElement => ({
  ...updateAllCells(table, { color: undefined, fill: undefined }),
  ...look.style,
});
