"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import type { Point } from "@/lib/document/geometry";
import {
  MAX_ELEMENT_JSON_LENGTH,
  MAX_TABLE_CELL_TEXT,
} from "@/lib/document/schema";
import type { DesignDocument, TableElement } from "@/lib/document/schema";
import { findElement, replaceElement } from "@/lib/editor/document-ops";
import type { EditorStoreApi, TableCellTarget } from "@/lib/editor/store";
import { selectDocument } from "@/lib/editor/store";
import {
  FALLBACK_FAMILIES,
  cssFamily,
  getFont,
  nearestWeight,
} from "@/lib/fonts/catalog";
import { isFontReady } from "@/lib/fonts/loader";
import { layoutTable } from "@/lib/table/layout";
import { fitRows, insertRow, stepCell, updateCell } from "@/lib/table/ops";
import type { CellRef } from "@/lib/table/ops";
import { canvasMeasurer } from "@/lib/text/canvas";

const CARET_COLOR = "#2563eb";
const DEGREES = Math.PI / 180;

// The table with the cell's new text, its rows grown to fit; null when the
// table would be too big to save
const withCellText = (
  table: TableElement,
  cell: CellRef,
  text: string
): TableElement | null => {
  const typed = updateCell(table, cell, { text });
  const fitted = fitRows(
    typed,
    layoutTable(typed, canvasMeasurer, isFontReady).neededRows
  );
  return JSON.stringify(fitted).length > MAX_ELEMENT_JSON_LENGTH
    ? null
    : fitted;
};

const tableIn = (doc: DesignDocument, id: string): TableElement | undefined => {
  const element = findElement(doc, id);
  return element?.type === "table" ? element : undefined;
};

const currentTable = (store: EditorStoreApi, id: string) =>
  tableIn(selectDocument(store.getState()), id);

// Closes the edit's undo step; the last cell typed in stays picked
const finishEditing = (store: EditorStoreApi, id: string) => {
  const state = store.getState();
  state.end();
  const now = state.tableCell;
  if (now?.id === id && now.editing) {
    state.setTableCell({ ...now, editing: false });
  }
};

export interface TableCellEditorProps {
  table: TableElement;
  target: TableCellTarget;
  origin: Point;
  zoom: number;
}

// A textarea laid over the cell being typed in, in the cell's font, colour
// and alignment (the table leaves that cell's text out while it shows).
// Each input goes into the table at once, so the row grows as it fills and
// collaborators see it. One editor (and one undo step) per typing session
// on a table: Tab moves it to the next cell (adding a row after the last),
// Escape stops typing.
export const TableCellEditor = ({
  table,
  target,
  origin,
  zoom,
}: TableCellEditorProps) => {
  const store = useEditorStoreApi();
  const ref = useRef<HTMLTextAreaElement>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { id } = table;
  const cellRef: CellRef = { column: target.column, row: target.row };
  const layout = layoutTable(table, canvasMeasurer, isFontReady);
  const laidOut = layout.cells.find(
    (cell) => cell.row === target.row && cell.column === target.column
  );

  // One transaction for the typing session. React StrictMode (dev)
  // unmounts and remounts effects once; the deferred finish lets that
  // remount cancel it.
  useEffect(() => {
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    } else {
      store.getState().begin();
    }
    return () => {
      finishTimerRef.current = setTimeout(() => {
        finishTimerRef.current = null;
        finishEditing(store, id);
      }, 0);
    };
  }, [store, id]);

  // Each cell starts with its text, all selected
  const { column, row } = target;
  useLayoutEffect(() => {
    const area = ref.current;
    const current = currentTable(store, id);
    if (!area) {
      return;
    }
    area.value = current?.cells[row]?.[column]?.text ?? "";
    area.focus();
    area.select();
  }, [store, id, row, column]);

  // Laid over the cell, following zoom, pan and the table's turn. Applied
  // imperatively because inline style props are off-limits here.
  useLayoutEffect(() => {
    const area = ref.current;
    if (!(area && laidOut)) {
      return;
    }
    const cos = Math.cos(table.rotation * DEGREES);
    const sin = Math.sin(table.rotation * DEGREES);
    const corner = {
      x: table.x + laidOut.x * cos - laidOut.y * sin,
      y: table.y + laidOut.x * sin + laidOut.y * cos,
    };
    const font = getFont(table.fontId);
    const weight = nearestWeight(font, laidOut.style.weight);
    const italic = laidOut.style.italic && font.italic;
    const ready = isFontReady({ fontId: font.id, italic, text: "", weight });
    const top = (laidOut.textY - laidOut.y) * zoom;
    const { style } = area;
    style.left = `${origin.x + corner.x * zoom}px`;
    style.top = `${origin.y + corner.y * zoom}px`;
    style.width = `${laidOut.width * zoom}px`;
    style.height = `${laidOut.height * zoom}px`;
    style.transform = `rotate(${table.rotation}deg)`;
    style.padding = `${top}px ${table.padding * zoom}px 0`;
    style.fontFamily = ready
      ? cssFamily(font)
      : FALLBACK_FAMILIES[font.category];
    style.fontSize = `${table.fontSize * zoom}px`;
    style.fontWeight = String(weight);
    style.fontStyle = italic ? "italic" : "normal";
    style.lineHeight = String(table.lineHeight);
    style.textAlign = laidOut.style.align;
    style.color = laidOut.style.color;
    style.caretColor = CARET_COLOR;
  });

  const apply = (text: string): boolean => {
    let applied = false;
    store.getState().change((doc) => {
      const current = tableIn(doc, table.id);
      const next = current ? withCellText(current, cellRef, text) : null;
      if (!next) {
        return doc;
      }
      applied = true;
      return replaceElement(doc, next);
    });
    return applied;
  };

  const handleInput = () => {
    const area = ref.current;
    if (!area) {
      return;
    }
    if (!apply(area.value)) {
      // Too much for one table: keep what it had
      const current = currentTable(store, table.id);
      area.value = current?.cells[target.row]?.[target.column]?.text ?? "";
    }
  };

  const moveTo = (direction: 1 | -1) => {
    const state = store.getState();
    let current = currentTable(store, table.id);
    if (!current) {
      return;
    }
    let next = stepCell(current, cellRef, direction);
    if (!next && direction === 1) {
      // Tab in the last cell adds a row to type on
      state.change((doc) => {
        const latest = tableIn(doc, table.id);
        return latest
          ? replaceElement(doc, insertRow(latest, latest.rows.length))
          : doc;
      });
      current = currentTable(store, table.id);
      next = current ? stepCell(current, cellRef, 1) : null;
    }
    if (next) {
      state.setTableCell({ ...next, editing: true, id: table.id });
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const modifier = event.metaKey || event.ctrlKey;
    if (event.key === "Escape" || (event.key === "Enter" && modifier)) {
      event.preventDefault();
      store.getState().setTableCell({ ...target, editing: false });
    } else if (event.key === "Tab") {
      event.preventDefault();
      moveTo(event.shiftKey ? -1 : 1);
    }
  };

  return (
    <textarea
      ref={ref}
      aria-label={`Row ${target.row + 1}, column ${target.column + 1}`}
      maxLength={MAX_TABLE_CELL_TEXT}
      spellCheck={false}
      className="selection:bg-primary/25 absolute z-20 m-0 origin-top-left resize-none overflow-hidden border-0 bg-transparent break-words whitespace-pre-wrap outline-none"
      onInput={handleInput}
      onKeyDown={handleKeyDown}
    />
  );
};
