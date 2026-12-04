"use client";

import type Konva from "konva";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Shape } from "react-konva";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { useFontsReady } from "@/hooks/use-fonts-ready";
import { isNonePaint } from "@/lib/document/color";
import type { TableElement } from "@/lib/document/schema";
import { findElement, replaceElement } from "@/lib/editor/document-ops";
import { selectTableCell } from "@/lib/editor/store";
import { isFontReady } from "@/lib/fonts/loader";
import {
  layoutTable,
  tableFontRequests,
  tableGridLines,
} from "@/lib/table/layout";
import type { TableLayout } from "@/lib/table/layout";
import { cellAt, fitRows } from "@/lib/table/ops";
import type { CellRef } from "@/lib/table/ops";
import { canvasMeasurer, paintTextLayout } from "@/lib/text/canvas";

// The shape that draws the table; its size is the table's while a side
// handle drags it (see element-node's resizeTableLive)
export const TABLE_BODY_NAME = "table-body";

// What the table shape draws from. It lives on the node, so a side handle
// can resize the table live by changing only the node's size.
export interface TableShapeInput {
  table: TableElement;
  // The cell being typed in: its text editor draws it instead
  hiddenCell: CellRef | null;
  // Bumps when a font finishes loading, so the layout is measured again
  fontsKey: string;
}

const layouts = new WeakMap<
  Konva.Node,
  { input: TableShapeInput; width: number; height: number; layout: TableLayout }
>();

// The table as drawn at the node's (possibly live) size
export const tableLayoutOf = (node: Konva.Node): TableLayout => {
  const input = node.getAttr("tableInput") as TableShapeInput;
  const width = node.width();
  const height = node.height();
  const cached = layouts.get(node);
  if (
    cached?.input === input &&
    cached.width === width &&
    cached.height === height
  ) {
    return cached.layout;
  }
  const layout = layoutTable(
    { ...input.table, height, width },
    canvasMeasurer,
    isFontReady
  );
  layouts.set(node, { height, input, layout, width });
  return layout;
};

// How far a cell's fill reaches under the next filled cell, in page px
const FILL_OVERLAP = 1;

const hasFill = (fill: string | null): boolean => !isNonePaint(fill);

const isHidden = (cell: CellRef, hidden: CellRef | null) =>
  hidden !== null && hidden.row === cell.row && hidden.column === cell.column;

const drawTable = (context: Konva.Context, shape: Konva.Shape) => {
  const input = shape.getAttr("tableInput") as TableShapeInput;
  const { table } = input;
  const native = context._context;
  const layout = tableLayoutOf(shape);

  // Each fill reaches a little under the filled cells after it (drawn
  // later, on top), so no hairline of the page shows between them
  const filled = new Set(
    layout.cells
      .filter((cell) => hasFill(cell.style.fill))
      .map((cell) => `${cell.row}:${cell.column}`)
  );
  for (const cell of layout.cells) {
    if (cell.style.fill && hasFill(cell.style.fill)) {
      const right = filled.has(`${cell.row}:${cell.column + 1}`);
      const below = filled.has(`${cell.row + 1}:${cell.column}`);
      native.fillStyle = cell.style.fill;
      native.fillRect(
        cell.x,
        cell.y,
        cell.width + (right ? FILL_OVERLAP : 0),
        cell.height + (below ? FILL_OVERLAP : 0)
      );
    }
  }

  for (const cell of layout.cells) {
    if (isHidden(cell, input.hiddenCell) || cell.text.lines.length === 0) {
      continue;
    }
    native.save();
    native.beginPath();
    native.rect(cell.x, cell.y, cell.width, cell.height);
    native.clip();
    native.translate(cell.textX, cell.textY);
    paintTextLayout(native, cell.text, () => ({
      fill: cell.style.color,
      stroke: null,
      strokeWidth: 0,
    }));
    native.restore();
  }

  const lines = tableGridLines(
    { ...table, height: shape.height(), width: shape.width() },
    layout.columnEdges,
    layout.rowEdges
  );
  if (lines.length > 0) {
    native.save();
    native.strokeStyle = table.borderColor;
    native.lineWidth = table.borderWidth;
    native.lineCap = "square";
    native.beginPath();
    for (const line of lines) {
      native.moveTo(line.x1, line.y1);
      native.lineTo(line.x2, line.y2);
    }
    native.stroke();
    native.restore();
  }
};

// The whole box takes clicks, see-through cells too
const hitTable = (context: Konva.Context, shape: Konva.Shape) => {
  context.beginPath();
  context.rect(0, 0, shape.width(), shape.height());
  context.closePath();
  context.fillStrokeShape(shape);
};

const isNodeTransforming = (node: Konva.Node | null | undefined): boolean =>
  Boolean(
    node &&
    "isTransforming" in node &&
    typeof node.isTransforming === "function" &&
    node.isTransforming()
  );

// The cell under the pointer, in the table's own frame
const cellUnderPointer = (
  shape: Konva.Shape,
  table: TableElement
): CellRef | null => {
  const point = shape.getRelativePointerPosition();
  return point ? cellAt(table, point) : null;
};

export const TableNode = ({ element }: { element: TableElement }) => {
  const shapeRef = useRef<Konva.Shape>(null);
  const store = useEditorStoreApi();
  // Whether the table alone was selected when the press began: a click then
  // picks a cell, where the first click only selects the table
  const wasSelectedRef = useRef(false);
  const fonts = tableFontRequests(element);
  useFontsReady(fonts);
  const fontsKey = fonts.map((font) => String(isFontReady(font))).join("");
  const target = useEditor(selectTableCell);
  const hiddenRow =
    target?.id === element.id && target.editing ? target.row : null;
  const hiddenColumn =
    target?.id === element.id && target.editing ? target.column : null;

  const input = useMemo(
    (): TableShapeInput => ({
      fontsKey,
      hiddenCell:
        hiddenRow === null || hiddenColumn === null
          ? null
          : { column: hiddenColumn, row: hiddenRow },
      table: element,
    }),
    [element, fontsKey, hiddenRow, hiddenColumn]
  );

  // Rows grow to fit their text once it's measured (fonts load late, a
  // panel changes the type or a column's width). After every render, as
  // the measured text is what decides; the layout is cached on the node.
  useLayoutEffect(() => {
    const shape = shapeRef.current;
    if (!shape || isNodeTransforming(shape.getParent())) {
      return;
    }
    const { neededRows } = tableLayoutOf(shape);
    if (fitRows(element, neededRows) === element) {
      return;
    }
    store.getState().revise((doc) => {
      const current = findElement(doc, element.id);
      if (current?.type !== "table") {
        return doc;
      }
      const fitted = fitRows(
        current,
        layoutTable(current, canvasMeasurer, isFontReady).neededRows
      );
      return fitted === current ? doc : replaceElement(doc, fitted);
    });
  });

  const rememberSelection = () => {
    const { selectedIds } = store.getState();
    wasSelectedRef.current =
      selectedIds.length === 1 && selectedIds[0] === element.id;
  };

  const pickCell = (editing: boolean) => {
    const shape = shapeRef.current;
    if (!shape || element.locked) {
      return;
    }
    const cell = cellUnderPointer(shape, element);
    if (cell) {
      store.getState().setTableCell({ ...cell, editing, id: element.id });
    }
  };

  return (
    <Shape
      ref={shapeRef}
      name={TABLE_BODY_NAME}
      tableInput={input}
      width={element.width}
      height={element.height}
      sceneFunc={drawTable}
      hitFunc={hitTable}
      perfectDrawEnabled={false}
      onMouseDown={rememberSelection}
      onTouchStart={rememberSelection}
      onClick={(event) => {
        if (wasSelectedRef.current && !event.evt.shiftKey) {
          pickCell(false);
        }
      }}
      onTap={() => {
        if (wasSelectedRef.current) {
          pickCell(false);
        }
      }}
      onDblClick={() => pickCell(true)}
      onDblTap={() => pickCell(true)}
    />
  );
};
