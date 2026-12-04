"use client";

import {
  RiArrowRightLine,
  RiCheckboxBlankCircleLine,
  RiCheckboxBlankLine,
  RiSubtractLine,
} from "@remixicon/react";
import type { RemixiconComponentType } from "@remixicon/react";

import { GraphicTile } from "@/components/editor/panels/graphic-tile";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { Button } from "@/components/ui/button";
import { useInsertElement } from "@/hooks/use-insert-element";
import {
  createBoxElement,
  createFrameElement,
  createLinearElement,
  createTableElement,
} from "@/lib/document/factories";
import { FRAME_SHAPES } from "@/lib/document/frame-shapes";
import type { Size } from "@/lib/document/geometry";
import type { DesignElement } from "@/lib/document/schema";
import { BUILTIN_GRAPHICS } from "@/lib/graphics/builtin";

interface ShapeOption {
  label: string;
  icon: RemixiconComponentType;
  build: (page: Size) => DesignElement;
}

const SHAPES: ShapeOption[] = [
  {
    build: (page) => createBoxElement("rect", page),
    icon: RiCheckboxBlankLine,
    label: "Rectangle",
  },
  {
    build: (page) => createBoxElement("ellipse", page),
    icon: RiCheckboxBlankCircleLine,
    label: "Ellipse",
  },
  {
    build: (page) => createLinearElement("line", page),
    icon: RiSubtractLine,
    label: "Line",
  },
  {
    build: (page) => createLinearElement("arrow", page),
    icon: RiArrowRightLine,
    label: "Arrow",
  },
];

// Table sizes to start from, rows × columns
const TABLE_SIZES = [
  { columns: 2, rows: 2 },
  { columns: 3, rows: 3 },
  { columns: 4, rows: 3 },
  { columns: 3, rows: 5 },
  { columns: 4, rows: 5 },
  { columns: 5, rows: 6 },
] as const;

// A little picture of a grid: the header row dark, the rest outlined
const TablePreview = ({ rows, columns }: { rows: number; columns: number }) => (
  <svg
    viewBox={`0 0 ${columns * 6} ${rows * 4}`}
    className="h-8 w-12"
    aria-hidden
  >
    {Array.from({ length: rows }, (_row, row) =>
      Array.from({ length: columns }, (_column, column) => (
        <rect
          // oxlint-disable-next-line react/no-array-index-key -- a cell is its place in the grid
          key={`${row}-${column}`}
          x={column * 6 + 0.5}
          y={row * 4 + 0.5}
          width={5}
          height={3}
          className={
            row === 0 ? "fill-foreground/70" : "fill-muted-foreground/25"
          }
        />
      ))
    )}
  </svg>
);

export const ShapesPanel = () => {
  const insert = useInsertElement();

  return (
    <>
      <PanelSection title="Tables">
        <div className="grid grid-cols-3 gap-2">
          {TABLE_SIZES.map((size) => (
            <Button
              key={`${size.rows}x${size.columns}`}
              variant="outline"
              className="h-20 flex-col"
              aria-label={`Table, ${size.rows} rows by ${size.columns} columns`}
              onClick={() => insert((page) => createTableElement(page, size))}
            >
              <TablePreview rows={size.rows} columns={size.columns} />
              <span className="text-xs">
                {size.rows} × {size.columns}
              </span>
            </Button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Shapes">
        <div className="grid grid-cols-2 gap-2">
          {SHAPES.map((shape) => (
            <Button
              key={shape.label}
              variant="outline"
              className="h-20 flex-col"
              onClick={() => insert(shape.build)}
            >
              <shape.icon />
              {shape.label}
            </Button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Frames">
        <div className="grid grid-cols-3 gap-2">
          {FRAME_SHAPES.map((shape) => (
            <Button
              key={shape.id}
              variant="outline"
              className="h-20 flex-col"
              aria-label={`${shape.label} frame`}
              onClick={() =>
                insert((page) => createFrameElement(page, shape.id))
              }
            >
              <svg viewBox="0 0 1 1" className="size-8" aria-hidden>
                <path d={shape.path} className="fill-muted-foreground/40" />
              </svg>
              <span className="text-xs">{shape.label}</span>
            </Button>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          Drop a photo onto a frame to fill it.
        </p>
      </PanelSection>
      <PanelSection title="Stickers">
        <ul className="grid grid-cols-4 gap-2" aria-label="Stickers">
          {BUILTIN_GRAPHICS.map((graphic) => (
            <li key={graphic.id}>
              <GraphicTile graphic={graphic} />
            </li>
          ))}
        </ul>
      </PanelSection>
    </>
  );
};
