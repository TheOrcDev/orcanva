"use client";

import type Konva from "konva";
import { useRef, useState } from "react";
import { Group, Line, Rect } from "react-konva";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { useCoarsePointer } from "@/hooks/use-coarse-pointer";
import type { TableElement } from "@/lib/document/schema";
import { findElement, replaceElement } from "@/lib/editor/document-ops";
import { selectTableCell } from "@/lib/editor/store";
import { isFontReady } from "@/lib/fonts/loader";
import { layoutTable } from "@/lib/table/layout";
import {
  MIN_TABLE_TRACK,
  columnWidths,
  dragTrackEdge,
  rowHeights,
  trackEdges,
} from "@/lib/table/ops";
import type { TableAxis } from "@/lib/table/ops";
import { canvasMeasurer } from "@/lib/text/canvas";

const ACCENT = "#2563eb";
// How wide the grab area along a line is, in screen pixels
const GRAB_PX = 10;
// Under a finger (a coarse pointer)
const TOUCH_GRAB_PX = 24;

interface EdgeProps {
  table: TableElement;
  axis: TableAxis;
  // The line after this column (or row)
  index: number;
  // Where it is in the table's frame
  at: number;
  zoom: number;
}

const setCursor = (
  event: Konva.KonvaEventObject<MouseEvent>,
  cursor: string
) => {
  const container = event.target.getStage()?.container();
  if (container) {
    container.style.cursor = cursor;
  }
};

// The smallest each column (or row) may get: room for its padding and a
// line of text
const minimumSizes = (table: TableElement, axis: TableAxis): number[] => {
  if (axis === "columns") {
    const least = Math.max(MIN_TABLE_TRACK, table.padding * 2 + table.fontSize);
    return table.columns.map(() => least);
  }
  return layoutTable(table, canvasMeasurer, isFontReady).neededRows;
};

// A line between two columns, or under a row, that drags to resize them
// (see dragTrackEdge); one drag is one undo step
const TableEdge = ({ table, axis, index, at, zoom }: EdgeProps) => {
  const store = useEditorStoreApi();
  const coarse = useCoarsePointer();
  const [active, setActive] = useState(false);
  // The table, where the line was and how small each track may get, as the
  // drag began
  const startRef = useRef<{
    table: TableElement;
    at: number;
    min: number[];
  } | null>(null);
  const isColumn = axis === "columns";
  const grab = (coarse ? TOUCH_GRAB_PX : GRAB_PX) / zoom;
  const length = isColumn ? table.height : table.width;

  const handleDragStart = () => {
    store.getState().begin();
    startRef.current = { at, min: minimumSizes(table, axis), table };
  };

  const handleDragMove = (event: Konva.KonvaEventObject<DragEvent>) => {
    const node = event.target;
    // Only across the line, in the table's frame
    if (isColumn) {
      node.y(0);
    } else {
      node.x(0);
    }
    const start = startRef.current;
    if (!start) {
      return;
    }
    const delta = (isColumn ? node.x() : node.y()) + grab / 2 - start.at;
    const next = dragTrackEdge(start.table, axis, index, delta, start.min);
    store.getState().change((doc) => {
      const current = findElement(doc, table.id);
      return current?.type === "table" ? replaceElement(doc, next) : doc;
    });
  };

  const handleDragEnd = (event: Konva.KonvaEventObject<DragEvent>) => {
    startRef.current = null;
    store.getState().end();
    // The table redraws the line where it ended up
    const node = event.target;
    node.position(
      isColumn ? { x: at - grab / 2, y: 0 } : { x: 0, y: at - grab / 2 }
    );
  };

  return (
    <Group>
      {active ? (
        <Line
          points={isColumn ? [at, 0, at, length] : [0, at, length, at]}
          stroke={ACCENT}
          strokeWidth={2 / zoom}
          listening={false}
        />
      ) : null}
      <Rect
        x={isColumn ? at - grab / 2 : 0}
        y={isColumn ? 0 : at - grab / 2}
        width={isColumn ? grab : length}
        height={isColumn ? length : grab}
        fill="rgba(0,0,0,0)"
        draggable
        onMouseEnter={(event) => {
          setActive(true);
          setCursor(event, isColumn ? "col-resize" : "row-resize");
        }}
        onMouseLeave={(event) => {
          setActive(false);
          setCursor(event, "");
        }}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
      />
    </Group>
  );
};

// What a lone, unlocked table shows on top of it: the picked cell, and lines
// between its columns and rows that drag to resize them. Drawn in page
// coordinates, turned with the table.
export const TableHandles = ({
  table,
  zoom,
}: {
  table: TableElement;
  zoom: number;
}) => {
  const target = useEditor(selectTableCell);
  const columnEdges = trackEdges(columnWidths(table));
  const rowEdges = trackEdges(rowHeights(table));
  const picked = target?.id === table.id ? target : null;
  const cellBox = picked
    ? {
        height: (rowEdges[picked.row + 1] ?? 0) - (rowEdges[picked.row] ?? 0),
        width:
          (columnEdges[picked.column + 1] ?? 0) -
          (columnEdges[picked.column] ?? 0),
        x: columnEdges[picked.column] ?? 0,
        y: rowEdges[picked.row] ?? 0,
      }
    : null;

  return (
    <Group x={table.x} y={table.y} rotation={table.rotation}>
      {cellBox ? (
        <Rect
          {...cellBox}
          stroke={ACCENT}
          strokeWidth={2 / zoom}
          listening={false}
        />
      ) : null}
      {columnEdges.slice(1, -1).map((at, index) => (
        <TableEdge
          // oxlint-disable-next-line react/no-array-index-key -- a line is its place between two columns
          key={`column-${index}`}
          table={table}
          axis="columns"
          index={index}
          at={at}
          zoom={zoom}
        />
      ))}
      {/* Under every row, the last one too, so it can be resized alone */}
      {rowEdges.slice(1).map((at, index) => (
        <TableEdge
          // oxlint-disable-next-line react/no-array-index-key -- a line is its place between two rows
          key={`row-${index}`}
          table={table}
          axis="rows"
          index={index}
          at={at}
          zoom={zoom}
        />
      ))}
    </Group>
  );
};
