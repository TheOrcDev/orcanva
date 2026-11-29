"use client";

import { RiArrowLeftRightLine } from "@remixicon/react";

import { ShapePaintProperties } from "@/components/editor/panels/shape-paint-properties";
import { Button } from "@/components/ui/button";
import { useUpdateElement } from "@/hooks/use-selected-element";
import type { LinearElement } from "@/lib/document/schema";

export const LineProperties = ({ element }: { element: LinearElement }) => {
  const update = useUpdateElement(element.id);
  const [x1, y1, x2, y2] = element.points;

  return (
    <>
      <ShapePaintProperties elements={[element]} />
      {element.type === "arrow" ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => update({ points: [x2, y2, x1, y1] })}
        >
          <RiArrowLeftRightLine data-icon="inline-start" />
          Reverse direction
        </Button>
      ) : null}
    </>
  );
};
