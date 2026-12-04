"use client";

import {
  RiAlignBottom,
  RiAlignCenter,
  RiAlignLeft,
  RiAlignRight,
  RiAlignTop,
  RiAlignVertically,
  RiBold,
  RiDeleteColumn,
  RiDeleteRow,
  RiInsertColumnLeft,
  RiInsertColumnRight,
  RiInsertRowBottom,
  RiInsertRowTop,
  RiItalic,
  RiLayoutColumnLine,
  RiLayoutRowLine,
} from "@remixicon/react";
import type { RemixiconComponentType } from "@remixicon/react";
import { useCallback, useId } from "react";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { ColorPicker } from "@/components/editor/panels/color-picker";
import type { ColorPickerProps } from "@/components/editor/panels/color-picker";
import { FontPicker } from "@/components/editor/panels/font-picker";
import { IconAction } from "@/components/editor/panels/icon-action";
import { NumberInput } from "@/components/editor/panels/number-input";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { TransactionSlider } from "@/components/editor/panels/transaction-slider";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useUpdateElement } from "@/hooks/use-selected-element";
import {
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  textAlignSchema,
} from "@/lib/document/schema";
import type {
  TableBorderStyle,
  TableElement,
  TableVerticalAlign,
  TextAlign,
} from "@/lib/document/schema";
import { findElement, replaceElement } from "@/lib/editor/document-ops";
import { selectTableCell } from "@/lib/editor/store";
import { getFont, nearestWeight } from "@/lib/fonts/catalog";
import { cellStyleOf } from "@/lib/table/layout";
import {
  TABLE_LOOKS,
  applyTableLook,
  borderStyleOf,
  columnWidths,
  distributeTracks,
  insertColumn,
  insertRow,
  removeColumn,
  removeRow,
  resizeGrid,
  rowHeights,
  setTrackSize,
  updateCell,
  verticalAlignOf,
} from "@/lib/table/ops";
import type { CellPatch, CellRef } from "@/lib/table/ops";

const BOLD_WEIGHT = 700;
const MAX_BORDER_WIDTH = 20;
const MAX_TABLE_FONT_SIZE = 400;

const ALIGNMENTS: {
  icon: RemixiconComponentType;
  label: string;
  value: TextAlign;
}[] = [
  { icon: RiAlignLeft, label: "Align left", value: "left" },
  { icon: RiAlignCenter, label: "Align center", value: "center" },
  { icon: RiAlignRight, label: "Align right", value: "right" },
];

const VERTICAL_ALIGNMENTS: {
  icon: RemixiconComponentType;
  label: string;
  value: TableVerticalAlign;
}[] = [
  { icon: RiAlignTop, label: "Align top", value: "top" },
  { icon: RiAlignVertically, label: "Align middle", value: "middle" },
  { icon: RiAlignBottom, label: "Align bottom", value: "bottom" },
];

const BORDER_STYLES: { label: string; value: TableBorderStyle }[] = [
  { label: "All", value: "all" },
  { label: "Outer", value: "outer" },
  { label: "Inner", value: "inner" },
  { label: "Rows", value: "horizontal" },
  { label: "None", value: "none" },
];

// A colour picker with its name shown above it: the table has several
// side by side, which a section title alone wouldn't tell apart
const ColorField = (props: ColorPickerProps) => (
  <div className="flex min-w-0 flex-col gap-1">
    <span className="text-muted-foreground text-xs">{props.label}</span>
    <ColorPicker {...props} />
  </div>
);

// Runs a table edit as one undo step (or as part of the open one)
const useChangeTable = (id: string) => {
  const store = useEditorStoreApi();
  return useCallback(
    (recipe: (table: TableElement) => TableElement) =>
      store.getState().change((doc) => {
        const current = findElement(doc, id);
        if (current?.type !== "table") {
          return doc;
        }
        const next = recipe(current);
        return next === current ? doc : replaceElement(doc, next);
      }),
    [store, id]
  );
};

const AlignButtons = ({
  value,
  onChange,
}: {
  value: TextAlign;
  onChange: (align: TextAlign) => void;
}) => (
  <ToggleGroup
    variant="outline"
    size="sm"
    value={[value]}
    onValueChange={(next) => {
      const parsed = textAlignSchema.safeParse(next[0]);
      if (parsed.success) {
        onChange(parsed.data);
      }
    }}
  >
    {ALIGNMENTS.map((alignment) => (
      <ToggleGroupItem
        key={alignment.value}
        value={alignment.value}
        aria-label={alignment.label}
      >
        <alignment.icon />
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
);

// Rows, columns and looks for the whole table
const GridSection = ({ table }: { table: TableElement }) => {
  const changeTable = useChangeTable(table.id);
  return (
    <PanelSection title="Table">
      <div className="grid grid-cols-2 gap-2">
        <NumberInput
          label="Rows"
          min={1}
          max={MAX_TABLE_ROWS}
          value={table.rows.length}
          onCommit={(rows) =>
            changeTable((current) =>
              resizeGrid(current, rows, current.columns.length)
            )
          }
        />
        <NumberInput
          label="Cols"
          min={1}
          max={MAX_TABLE_COLUMNS}
          value={table.columns.length}
          onCommit={(columns) =>
            changeTable((current) =>
              resizeGrid(current, current.rows.length, columns)
            )
          }
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            changeTable((current) => distributeTracks(current, "columns"))
          }
        >
          <RiLayoutColumnLine />
          Even columns
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            changeTable((current) => distributeTracks(current, "rows"))
          }
        >
          <RiLayoutRowLine />
          Even rows
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {TABLE_LOOKS.map((look) => (
          <Button
            key={look.id}
            variant="outline"
            size="xs"
            onClick={() =>
              changeTable((current) => applyTableLook(current, look))
            }
          >
            {look.label}
          </Button>
        ))}
      </div>
    </PanelSection>
  );
};

const CellActions = ({
  table,
  cell,
}: {
  table: TableElement;
  cell: CellRef;
}) => {
  const changeTable = useChangeTable(table.id);
  const store = useEditorStoreApi();
  // Picks the cell that's now where `next` says, after a row or column
  // came or went
  const pick = (next: CellRef) =>
    store.getState().setTableCell({ ...next, editing: false, id: table.id });
  const actions = [
    {
      disabled: table.rows.length >= MAX_TABLE_ROWS,
      handleClick: () => {
        changeTable((current) => insertRow(current, cell.row));
        pick({ ...cell, row: cell.row + 1 });
      },
      icon: RiInsertRowTop,
      label: "Add row above",
    },
    {
      disabled: table.rows.length >= MAX_TABLE_ROWS,
      handleClick: () =>
        changeTable((current) => insertRow(current, cell.row + 1)),
      icon: RiInsertRowBottom,
      label: "Add row below",
    },
    {
      disabled: table.columns.length >= MAX_TABLE_COLUMNS,
      handleClick: () => {
        changeTable((current) => insertColumn(current, cell.column));
        pick({ ...cell, column: cell.column + 1 });
      },
      icon: RiInsertColumnLeft,
      label: "Add column left",
    },
    {
      disabled: table.columns.length >= MAX_TABLE_COLUMNS,
      handleClick: () =>
        changeTable((current) => insertColumn(current, cell.column + 1)),
      icon: RiInsertColumnRight,
      label: "Add column right",
    },
    {
      disabled: table.rows.length <= 1,
      handleClick: () => {
        changeTable((current) => removeRow(current, cell.row));
        pick({ ...cell, row: Math.max(0, cell.row - 1) });
      },
      icon: RiDeleteRow,
      label: "Delete row",
    },
    {
      disabled: table.columns.length <= 1,
      handleClick: () => {
        changeTable((current) => removeColumn(current, cell.column));
        pick({ ...cell, column: Math.max(0, cell.column - 1) });
      },
      icon: RiDeleteColumn,
      label: "Delete column",
    },
  ];
  return (
    <div className="flex flex-wrap gap-1">
      {actions.map((action) => (
        <IconAction
          key={action.label}
          label={action.label}
          icon={action.icon}
          disabled={action.disabled}
          onClick={action.handleClick}
        />
      ))}
    </div>
  );
};

// The picked cell: its row and column, sizes and its own styles
const CellSection = ({
  table,
  cell,
}: {
  table: TableElement;
  cell: CellRef;
}) => {
  const changeTable = useChangeTable(table.id);
  const style = cellStyleOf(table, cell);
  const own = table.cells[cell.row]?.[cell.column];
  const font = getFont(table.fontId);
  const patchCell = (patch: CellPatch) =>
    changeTable((current) => updateCell(current, cell, patch));
  const hasOwnStyle =
    own !== undefined && Object.keys(own).some((key) => key !== "text");
  const width = columnWidths(table)[cell.column] ?? 0;
  const height = rowHeights(table)[cell.row] ?? 0;

  return (
    <PanelSection
      title={`Cell · row ${cell.row + 1}, column ${cell.column + 1}`}
    >
      <CellActions table={table} cell={cell} />
      <div className="grid grid-cols-2 gap-2">
        <NumberInput
          label="Col W"
          min={1}
          value={width}
          onCommit={(size) =>
            changeTable((current) =>
              setTrackSize(current, "columns", cell.column, size)
            )
          }
        />
        <NumberInput
          label="Row H"
          min={1}
          value={height}
          onCommit={(size) =>
            changeTable((current) =>
              setTrackSize(current, "rows", cell.row, size)
            )
          }
        />
      </div>
      <ColorField
        label="Cell fill"
        value={style.fill}
        noneLabel="No fill"
        onChange={(fill) => patchCell({ fill })}
        onNone={() => patchCell({ fill: null })}
      />
      <ColorField
        label="Cell text color"
        value={style.color}
        onChange={(color) => patchCell({ color })}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AlignButtons
          value={style.align}
          onChange={(align) => patchCell({ align })}
        />
        <div className="flex gap-1">
          <Toggle
            variant="outline"
            size="sm"
            aria-label="Bold cell"
            pressed={style.weight >= BOLD_WEIGHT}
            onPressedChange={(bold) =>
              patchCell({ weight: bold ? BOLD_WEIGHT : table.weight })
            }
          >
            <RiBold />
          </Toggle>
          <Toggle
            variant="outline"
            size="sm"
            aria-label="Italic cell"
            disabled={!font.italic}
            pressed={style.italic && font.italic}
            onPressedChange={(italic) => patchCell({ italic })}
          >
            <RiItalic />
          </Toggle>
        </div>
      </div>
      {hasOwnStyle ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            patchCell({
              align: undefined,
              color: undefined,
              fill: undefined,
              italic: undefined,
              weight: undefined,
            })
          }
        >
          Reset cell style
        </Button>
      ) : null}
    </PanelSection>
  );
};

// Type for every cell that doesn't set its own
const TextSection = ({ table }: { table: TableElement }) => {
  const update = useUpdateElement(table.id);
  const brandFontIds = useEditor((state) => state.brandKit?.fonts);
  const font = getFont(table.fontId);
  const verticalAlign = verticalAlignOf(table);

  return (
    <PanelSection title="Text">
      <FontPicker
        value={font}
        brandFontIds={brandFontIds}
        onChange={(next) =>
          update({
            fontId: next.id,
            italic: table.italic && next.italic,
            weight: nearestWeight(next, table.weight),
          })
        }
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberInput
          label="Size"
          min={1}
          max={MAX_TABLE_FONT_SIZE}
          value={table.fontSize}
          onCommit={(fontSize) => update({ fontSize })}
        />
        <ColorField
          label="Text color"
          value={table.color}
          onChange={(color) => update({ color })}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AlignButtons
          value={table.align}
          onChange={(align) => update({ align })}
        />
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[verticalAlign]}
          onValueChange={(next) => {
            const value = VERTICAL_ALIGNMENTS.find(
              (item) => item.value === next[0]
            );
            if (value) {
              update({ verticalAlign: value.value });
            }
          }}
        >
          {VERTICAL_ALIGNMENTS.map((alignment) => (
            <ToggleGroupItem
              key={alignment.value}
              value={alignment.value}
              aria-label={alignment.label}
            >
              <alignment.icon />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex gap-1">
        <Toggle
          variant="outline"
          size="sm"
          aria-label="Bold"
          pressed={table.weight >= BOLD_WEIGHT}
          onPressedChange={(bold) =>
            update({ weight: nearestWeight(font, bold ? BOLD_WEIGHT : 400) })
          }
        >
          <RiBold />
        </Toggle>
        <Toggle
          variant="outline"
          size="sm"
          aria-label="Italic"
          disabled={!font.italic}
          pressed={table.italic && font.italic}
          onPressedChange={(italic) => update({ italic })}
        >
          <RiItalic />
        </Toggle>
      </div>
    </PanelSection>
  );
};

// The first row as a header, and cell backgrounds
const FillSection = ({ table }: { table: TableElement }) => {
  const update = useUpdateElement(table.id);
  const headerId = useId();
  return (
    <PanelSection title="Cells">
      <Field orientation="horizontal">
        <FieldLabel htmlFor={headerId}>Header row</FieldLabel>
        <Switch
          id={headerId}
          checked={table.header}
          onCheckedChange={(header) => update({ header })}
        />
      </Field>
      {table.header ? (
        <div className="grid grid-cols-2 gap-2">
          <ColorField
            label="Header fill"
            value={table.headerFill}
            noneLabel="No fill"
            onChange={(headerFill) => update({ headerFill })}
            onNone={() => update({ headerFill: null })}
          />
          <ColorField
            label="Header text"
            value={table.headerColor}
            onChange={(headerColor) => update({ headerColor })}
          />
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <ColorField
          label="Cell fill"
          value={table.fill}
          noneLabel="No fill"
          onChange={(fill) => update({ fill })}
          onNone={() => update({ fill: null })}
        />
        <ColorField
          label="Banded rows"
          value={table.stripeFill}
          noneLabel="No bands"
          onChange={(stripeFill) => update({ stripeFill })}
          onNone={() => update({ stripeFill: null })}
        />
      </div>
      <TransactionSlider
        label="Padding"
        value={Math.round(table.padding)}
        min={0}
        max={Math.max(40, Math.round(table.fontSize * 2))}
        format={(value) => `${value}px`}
        onChange={(padding) => update({ padding })}
      />
    </PanelSection>
  );
};

// Which grid lines show, their colour and weight
const LinesSection = ({ table }: { table: TableElement }) => {
  const update = useUpdateElement(table.id);
  const style = borderStyleOf(table);
  return (
    <PanelSection title="Lines">
      <ToggleGroup
        variant="outline"
        size="sm"
        className="flex-wrap"
        value={[style]}
        onValueChange={(next) => {
          const value = BORDER_STYLES.find((item) => item.value === next[0]);
          if (value) {
            update({ borders: value.value });
          }
        }}
      >
        {BORDER_STYLES.map((item) => (
          <ToggleGroupItem
            key={item.value}
            value={item.value}
            aria-label={`${item.label} lines`}
          >
            {item.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {style === "none" ? null : (
        <>
          <ColorField
            label="Line color"
            value={table.borderColor}
            onChange={(borderColor) => update({ borderColor })}
          />
          <TransactionSlider
            label="Line width"
            value={Math.round(table.borderWidth)}
            min={0}
            max={MAX_BORDER_WIDTH}
            format={(value) => `${value}px`}
            onChange={(borderWidth) => update({ borderWidth })}
          />
        </>
      )}
    </PanelSection>
  );
};

export const TableProperties = ({ element }: { element: TableElement }) => {
  const target = useEditor(selectTableCell);
  const cell =
    target?.id === element.id && !element.locked
      ? { column: target.column, row: target.row }
      : null;

  return (
    <>
      <GridSection table={element} />
      {cell ? (
        <CellSection table={element} cell={cell} />
      ) : (
        <p className="text-muted-foreground text-xs">
          Click a cell of the selected table to style it, double-click to type
          in it. Drag the lines between columns and rows to resize them.
        </p>
      )}
      <TextSection table={element} />
      <FillSection table={element} />
      <LinesSection table={element} />
    </>
  );
};
