"use client";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { ColorPicker } from "@/components/editor/panels/color-picker";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { TransactionSlider } from "@/components/editor/panels/transaction-slider";
import { isNonePaint } from "@/lib/document/color";
import type {
  BoxShapeElement,
  DesignElement,
  LinearElement,
} from "@/lib/document/schema";
import { updateElement } from "@/lib/editor/document-ops";
import type { ElementPatch } from "@/lib/editor/document-ops";

const isBoxShape = (element: DesignElement): element is BoxShapeElement =>
  element.type === "rect" || element.type === "ellipse";

const isLinearShape = (element: DesignElement): element is LinearElement =>
  element.type === "line" || element.type === "arrow";

const BOX_STROKE_MAX = 100;
const LINE_STROKE_MAX = 80;
const LINE_STROKE_MIN = 1;

const same = <T,>(
  values: readonly T[]
): { mixed: boolean; value: T } | null => {
  const [first] = values;
  if (first === undefined) {
    return null;
  }
  return {
    mixed: values.some((value) => value !== first),
    value: first,
  };
};

const fillKey = (fill: BoxShapeElement["fill"]): string | null =>
  isNonePaint(fill) ? null : fill;

// Fill, stroke colour and width for the selected shapes. One or many; only
// rect/ellipse get a fill, lines and arrows keep a stroke. Mixed values
// show as Mixed and applying a colour writes it onto every unlocked target.
export const ShapePaintProperties = ({
  elements,
}: {
  elements: readonly DesignElement[];
}) => {
  const store = useEditorStoreApi();
  const boxes = elements.filter(isBoxShape);
  const lines = elements.filter(isLinearShape);
  const stroked = [...boxes, ...lines];
  if (stroked.length === 0) {
    return null;
  }

  const apply = (
    targets: readonly DesignElement[],
    patchFor: (element: DesignElement) => ElementPatch
  ) =>
    store.getState().change((doc) => {
      let next = doc;
      for (const element of targets) {
        next = updateElement(next, element.id, patchFor(element));
      }
      return next;
    });

  const fills = same(boxes.map((box) => fillKey(box.fill)));
  const strokes = same(stroked.map((shape) => shape.stroke));
  const widths = same(stroked.map((shape) => shape.strokeWidth));
  const lineOnly = boxes.length === 0;
  const strokeMin = lineOnly ? LINE_STROKE_MIN : 0;
  const strokeMax = lineOnly ? LINE_STROKE_MAX : BOX_STROKE_MAX;

  return (
    <>
      {fills ? (
        <PanelSection title="Fill">
          <ColorPicker
            label="Fill color"
            value={fills.value}
            mixed={fills.mixed}
            noneLabel="No fill"
            onChange={(fill) => apply(boxes, () => ({ fill }))}
            onNone={() => apply(boxes, () => ({ fill: null }))}
          />
        </PanelSection>
      ) : null}
      <PanelSection title="Stroke">
        <ColorPicker
          label="Stroke color"
          value={strokes?.value ?? "#111111"}
          mixed={strokes?.mixed}
          onChange={(stroke) => apply(stroked, () => ({ stroke }))}
        />
        <TransactionSlider
          label={lineOnly ? "Thickness" : "Width"}
          value={widths?.value ?? 0}
          min={strokeMin}
          max={strokeMax}
          format={(value) => (widths?.mixed ? "Mixed" : `${value}px`)}
          onChange={(strokeWidth) =>
            apply(stroked, (element) => ({
              strokeWidth: isLinearShape(element)
                ? Math.max(LINE_STROKE_MIN, strokeWidth)
                : strokeWidth,
            }))
          }
        />
      </PanelSection>
    </>
  );
};
