"use client";

import {
  RiCropLine,
  RiFlipHorizontalLine,
  RiFlipVerticalLine,
  RiLayoutMasonryLine,
  RiRulerLine,
} from "@remixicon/react";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { AiImageTools } from "@/components/editor/panels/ai-image-tools";
import { DeleteImageEverywhere } from "@/components/editor/panels/delete-image-everywhere";
import { ImageAdjustments } from "@/components/editor/panels/image-adjustments";
import { ImageFilters } from "@/components/editor/panels/image-filters";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { PhotoEffectsProperties } from "@/components/editor/panels/photo-effects-properties";
import { TransactionSlider } from "@/components/editor/panels/transaction-slider";
import { Button } from "@/components/ui/button";
import { useUpdateElement } from "@/hooks/use-selected-element";
import { fullPhotoSize } from "@/lib/document/crop";
import { centerIn, coverSize } from "@/lib/document/geometry";
import type { ImageElement } from "@/lib/document/schema";
import { moveElementTo, updateElement } from "@/lib/editor/document-ops";
import { STARTS_ADJUSTING } from "@/lib/editor/panel-adjusting";
import { scalePhotoEffects } from "@/lib/photo-effects/geometry";

export const ImageProperties = ({ element }: { element: ImageElement }) => {
  const store = useEditorStoreApi();
  const update = useUpdateElement(element.id);
  const asset = useEditor((state) =>
    state.assets.find((item) => item.id === element.assetId)
  );
  const maxRadius = Math.round(Math.min(element.width, element.height) / 2);

  // Cover the whole page, send to the bottom, and lock it in place
  const setAsBackground = () => {
    store.getState().change((doc) => {
      const source = asset ?? element;
      const page = { height: doc.height, width: doc.width };
      const size = coverSize(source, page);
      const origin = centerIn(size, page);
      // The whole photo is drawn this much bigger, and its effects with it
      const growth = size.width / fullPhotoSize(element, element.crop).width;
      const placed = updateElement(doc, element.id, {
        ...size,
        ...origin,
        ...scalePhotoEffects(element, growth),
        crop: null,
        locked: true,
        rotation: 0,
      });
      return moveElementTo(placed, element.id, 0);
    });
  };

  // The whole photo at its own ratio, keeping the current width
  const resetCrop = () => {
    if (!asset) {
      return;
    }
    update({
      crop: null,
      height: (element.width * asset.height) / asset.width,
    });
  };

  return (
    <>
      <PanelSection title="Image">
        <Button
          variant="outline"
          disabled={element.locked}
          onClick={() => store.getState().startCrop(element.id)}
          {...{ [STARTS_ADJUSTING]: "" }}
        >
          <RiCropLine data-icon="inline-start" />
          Crop
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-pressed={element.flipX}
            onClick={() => update({ flipX: !element.flipX })}
          >
            <RiFlipHorizontalLine data-icon="inline-start" />
            Flip H
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={element.flipY}
            onClick={() => update({ flipY: !element.flipY })}
          >
            <RiFlipVerticalLine data-icon="inline-start" />
            Flip V
          </Button>
          <Button variant="outline" size="sm" onClick={setAsBackground}>
            <RiLayoutMasonryLine data-icon="inline-start" />
            Fill page
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!asset}
            onClick={resetCrop}
          >
            <RiRulerLine data-icon="inline-start" />
            Reset crop
          </Button>
        </div>
      </PanelSection>
      <ImageFilters element={element} />
      <ImageAdjustments element={element} />
      <PhotoEffectsProperties element={element} />
      <AiImageTools element={element} />
      <DeleteImageEverywhere assetId={element.assetId} />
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
    </>
  );
};
