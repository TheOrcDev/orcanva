"use client";

import { PanelSection } from "@/components/editor/panels/panel-section";
import { ShapePaintProperties } from "@/components/editor/panels/shape-paint-properties";
import { TransactionSlider } from "@/components/editor/panels/transaction-slider";
import { useUpdateElement } from "@/hooks/use-selected-element";
import type { BoxShapeElement } from "@/lib/document/schema";

export const BoxShapeProperties = ({
  element,
}: {
  element: BoxShapeElement;
}) => {
  const update = useUpdateElement(element.id);
  const maxRadius = Math.round(Math.min(element.width, element.height) / 2);

  return (
    <>
      <ShapePaintProperties elements={[element]} />
      {element.type === "rect" ? (
        <PanelSection title="Corners">
          <TransactionSlider
            label="Radius"
            value={Math.min(element.cornerRadius, maxRadius)}
            min={0}
            max={Math.max(1, maxRadius)}
            format={(value) => `${value}px`}
            onChange={(cornerRadius) => update({ cornerRadius })}
          />
        </PanelSection>
      ) : null}
    </>
  );
};
